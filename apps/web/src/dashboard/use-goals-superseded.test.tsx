// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGoalCommands } from "./use-goal-commands";
import { useGoals } from "./use-goals";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: {
      list: (input: unknown, options: unknown) => api.list(input, options),
      update: (input: unknown) => api.update(input),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

const goal = { id: "goal-1", version: 7 } as unknown as GoalReadModel;
const editInput = { name: "Novo nome", target: 500 } as never;
const conflict = { code: "CONFLICT", data: { reason: "stale_version" } };

const UPDATED_LIST = "A lista foi atualizada";
const UPDATE_FULL =
  "Esta meta mudou em outro lugar ou já não está em andamento, então não foi alterada. A lista foi atualizada; abra a meta de novo para editar.";
const UPDATE_SHORT =
  "Esta meta mudou em outro lugar ou já não está em andamento, então não foi alterada.";

interface ListAnswer {
  goals: GoalReadModel[];
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

function mount(organizationId = "org-a") {
  return renderHook(
    ({ id }) => {
      const goals = useGoals(id);
      const commands = useGoalCommands(id, goals.reload);
      return { commands, goals };
    },
    { initialProps: { id: organizationId } }
  );
}

async function mountReady() {
  const view = mount();
  await waitFor(() =>
    expect(view.result.current.goals.state.isLoading).toBe(false)
  );
  return view;
}

async function startConflictedUpdate(
  view: Awaited<ReturnType<typeof mountReady>>
) {
  const rereadOfConflict = deferred<ListAnswer>();
  api.list.mockReturnValueOnce(rereadOfConflict.promise);
  let finished: Promise<unknown> = Promise.resolve();
  act(() => {
    finished = view.result.current.commands.update(goal, editInput);
  });
  await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
  return { finished: () => finished, rereadOfConflict };
}

afterEach(cleanup);

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ goals: [goal] });
  api.update.mockRejectedValue(conflict);
});

describe("a releitura do CONFLICT ultrapassada por outra", () => {
  it("a mais nova falha: não diz que a lista foi atualizada", async () => {
    const view = await mountReady();
    const { finished, rereadOfConflict } = await startConflictedUpdate(view);
    const newer = deferred<ListAnswer>();
    api.list.mockReturnValueOnce(newer.promise);

    let newerRead: Promise<boolean> = Promise.resolve(true);
    act(() => {
      newerRead = view.result.current.goals.reload();
    });
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));

    await act(async () => {
      rereadOfConflict.resolve({ goals: [goal] });
      newer.reject(new Error("leitura falhou"));
      await Promise.all([finished(), newerRead]);
    });

    expect(await newerRead).toBe(false);
    expect(view.result.current.commands.feedback).toEqual({
      kind: "error",
      text: UPDATE_SHORT,
    });
    expect(view.result.current.commands.feedback?.text).not.toContain(
      UPDATED_LIST
    );
    expect(view.result.current.goals.state.error).toBe(
      "Não foi possível carregar as metas. Tente novamente."
    );
    expect(view.result.current.commands.busy).toBeNull();
  });

  it("a mais nova conclui: a frase completa aparece, igual", async () => {
    const view = await mountReady();
    const { finished, rereadOfConflict } = await startConflictedUpdate(view);
    const newer = deferred<ListAnswer>();
    api.list.mockReturnValueOnce(newer.promise);

    let newerRead: Promise<boolean> = Promise.resolve(false);
    act(() => {
      newerRead = view.result.current.goals.reload();
    });
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));

    await act(async () => {
      rereadOfConflict.resolve({ goals: [goal] });
      newer.resolve({ goals: [goal] });
      await Promise.all([finished(), newerRead]);
    });

    expect(await newerRead).toBe(true);
    expect(view.result.current.commands.feedback).toEqual({
      kind: "error",
      text: UPDATE_FULL,
    });
    expect(view.result.current.commands.busy).toBeNull();
  });

  it("a mais nova ainda não respondeu: quem espera só termina com a resposta dela", async () => {
    const view = await mountReady();
    const { finished, rereadOfConflict } = await startConflictedUpdate(view);
    const newer = deferred<ListAnswer>();
    api.list.mockReturnValueOnce(newer.promise);
    act(() => {
      view.result.current.goals.reload();
    });
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));

    await act(async () => {
      rereadOfConflict.resolve({ goals: [goal] });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(view.result.current.commands.busy).toBe("update:goal-1");
    expect(view.result.current.commands.feedback).toBeNull();

    await act(async () => {
      newer.resolve({ goals: [goal] });
      await finished();
    });
    expect(view.result.current.commands.busy).toBeNull();
    expect(view.result.current.commands.feedback?.text).toBe(UPDATE_FULL);
  });

  it("a página desmonta no meio: a espera termina sem a frase da lista e sem erro solto", async () => {
    const view = await mountReady();
    const { finished, rereadOfConflict } = await startConflictedUpdate(view);
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);

    let outcome: unknown;
    try {
      view.unmount();
      await act(async () => {
        rereadOfConflict.reject(new Error("leitura falhou"));
        outcome = await finished();
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    } finally {
      process.off("unhandledRejection", unhandled);
    }

    expect(unhandled).not.toHaveBeenCalled();
    expect(outcome).toBe("conflict");
  });

  it("a organização muda no meio: a espera não herda a leitura da outra loja nem diz que a lista foi atualizada", async () => {
    const view = await mountReady();
    const { finished, rereadOfConflict } = await startConflictedUpdate(view);
    const otherOrganization = deferred<ListAnswer>();
    api.list.mockReturnValueOnce(otherOrganization.promise);

    view.rerender({ id: "org-b" });
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));

    await act(async () => {
      rereadOfConflict.resolve({ goals: [goal] });
      await finished();
    });

    expect(view.result.current.commands.busy).toBeNull();
    expect(view.result.current.commands.feedback?.text).not.toContain(
      UPDATED_LIST
    );
    expect(view.result.current.goals.state.isLoading).toBe(true);

    act(() => {
      otherOrganization.resolve({ goals: [] });
    });
    await waitFor(() =>
      expect(view.result.current.goals.state.isLoading).toBe(false)
    );
  });
});
