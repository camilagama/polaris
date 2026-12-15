// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGoalCommands } from "./use-goal-commands";
import { useGoals } from "./use-goals";

const api = vi.hoisted(() => ({
  cancel: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: {
      cancel: (input: unknown) => api.cancel(input),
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
const CANCEL_FULL =
  "Esta meta mudou em outro lugar ou já não está em andamento. A lista foi atualizada.";
const CANCEL_SHORT =
  "Esta meta mudou em outro lugar ou já não está em andamento.";

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

function mount() {
  return renderHook(() => {
    const goals = useGoals("org-a");
    const commands = useGoalCommands("org-a", goals.reload);
    return { commands, goals };
  });
}

async function mountReady() {
  const view = mount();
  await waitFor(() =>
    expect(view.result.current.goals.state.isLoading).toBe(false)
  );
  return view;
}

afterEach(cleanup);

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ goals: [goal] });
});

const COMMANDS = [
  ["alterar", "update", UPDATE_FULL, UPDATE_SHORT],
  ["cancelar", "cancel", CANCEL_FULL, CANCEL_SHORT],
] as const;

describe("o CONFLICT de uma meta cuja releitura da lista falhou", () => {
  for (const [label, command, , short] of COMMANDS) {
    it(`${label}: não diz que a lista foi atualizada, só a primeira parte da frase`, async () => {
      api[command].mockRejectedValue(conflict);
      const { result } = await mountReady();
      api.list.mockRejectedValue(new Error("leitura falhou"));

      await act(async () => {
        await (command === "update"
          ? result.current.commands.update(goal, editInput)
          : result.current.commands.cancel(goal));
      });

      expect(result.current.commands.feedback).toEqual({
        kind: "error",
        text: short,
      });
      expect(result.current.commands.feedback?.text).not.toContain(
        UPDATED_LIST
      );
      expect(result.current.goals.state.error).toBe(
        "Não foi possível carregar as metas. Tente novamente."
      );
      expect(result.current.commands.busy).toBeNull();
    });
  }
});

describe("o CONFLICT de uma meta cuja releitura da lista concluiu", () => {
  for (const [label, command, full] of COMMANDS) {
    it(`${label}: diz a frase completa, só depois da releitura`, async () => {
      api[command].mockRejectedValue(conflict);
      const { result } = await mountReady();
      const reread = deferred<{ goals: GoalReadModel[] }>();
      api.list.mockReturnValue(reread.promise);

      let finished: Promise<unknown> = Promise.resolve();
      act(() => {
        finished =
          command === "update"
            ? result.current.commands.update(goal, editInput)
            : result.current.commands.cancel(goal);
      });
      await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
      expect(result.current.commands.busy).toBe(`${command}:goal-1`);
      expect(result.current.commands.feedback).toBeNull();

      await act(async () => {
        reread.resolve({ goals: [goal] });
        await finished;
      });

      expect(result.current.commands.feedback).toEqual({
        kind: "error",
        text: full,
      });
      expect(result.current.commands.busy).toBeNull();
    });
  }
});

describe("useGoals.reload", () => {
  it("devolve false só quando a própria leitura falhou", async () => {
    const { result } = await mountReady();
    api.list.mockRejectedValueOnce(new Error("leitura falhou"));
    let read: boolean | undefined;
    await act(async () => {
      read = await result.current.goals.reload();
    });
    expect(read).toBe(false);
  });

  it("devolve true quando a leitura concluiu e quando outra mais nova a ultrapassou", async () => {
    const { result } = await mountReady();
    const older = deferred<{ goals: GoalReadModel[] }>();
    api.list.mockReturnValueOnce(older.promise);
    api.list.mockResolvedValueOnce({ goals: [goal] });
    const reads: boolean[] = [];
    await act(async () => {
      const first = result.current.goals.reload().then((v) => reads.push(v));
      const second = result.current.goals.reload().then((v) => reads.push(v));
      older.reject(new Error("ultrapassada"));
      await Promise.all([first, second]);
    });
    expect(reads).toEqual([true, true]);
  });
});
