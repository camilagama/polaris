// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { goalErrorMessage } from "./goal-errors";
import type { GoalCreateInput, GoalEditInput } from "./goal-model";
import { useGoalCommands } from "./use-goal-commands";

const createGoal = vi.fn();
const updateGoal = vi.fn();
const cancelGoal = vi.fn();
const reload = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: {
      cancel: (input: unknown) => cancelGoal(input),
      create: (input: unknown) => createGoal(input),
      update: (input: unknown) => updateGoal(input),
    },
  },
}));

const goal = { id: "goal-1", version: 7 } as unknown as GoalReadModel;
const createInput = { name: "Meta de março" } as unknown as GoalCreateInput;
const editInput = {
  name: "Novo nome",
  target: 500,
} as unknown as GoalEditInput;

const limitRefusal = {
  code: "CONFLICT",
  data: { reason: "entitlement_limit_reached" },
};
const conflict = { code: "CONFLICT", data: { reason: "stale_version" } };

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
  return renderHook(() => useGoalCommands("org-a", reload));
}

afterEach(cleanup);

beforeEach(() => {
  for (const mock of [createGoal, updateGoal, cancelGoal, reload]) {
    mock.mockReset();
  }
  reload.mockResolvedValue(undefined);
  createGoal.mockResolvedValue({});
  updateGoal.mockResolvedValue({ changed: true });
  cancelGoal.mockResolvedValue({ changed: true });
});

describe("useGoalCommands: o que cada resultado diz", () => {
  it("criar manda o organizationId, diz 'Meta criada.', devolve ok e relê a lista", async () => {
    const { result } = mount();
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.create(createInput);
    });
    expect(createGoal).toHaveBeenCalledTimes(1);
    expect(createGoal.mock.calls[0]?.[0]).toEqual({
      ...createInput,
      organizationId: "org-a",
    });
    expect(outcome).toBe("ok");
    expect(result.current.feedback).toEqual({
      kind: "success",
      text: "Meta criada.",
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("atualizar manda a versão da meta e diz 'Meta atualizada.' ou 'Nada mudou.'", async () => {
    const { result } = mount();
    await act(async () => {
      await result.current.update(goal, editInput);
    });
    expect(updateGoal.mock.calls[0]?.[0]).toEqual({
      expectedVersion: 7,
      id: "goal-1",
      name: "Novo nome",
      organizationId: "org-a",
      target: 500,
    });
    expect(result.current.feedback).toEqual({
      kind: "success",
      text: "Meta atualizada.",
    });

    updateGoal.mockResolvedValue({ changed: false });
    await act(async () => {
      await result.current.update(goal, editInput);
    });
    expect(updateGoal.mock.calls[1]?.[0]).toMatchObject({ expectedVersion: 7 });
    expect(result.current.feedback).toEqual({
      kind: "success",
      text: "Nada mudou.",
    });
  });

  it("cancelar manda a versão da meta e diz as duas frases", async () => {
    const { result } = mount();
    await act(async () => {
      await result.current.cancel(goal);
    });
    expect(cancelGoal.mock.calls[0]?.[0]).toEqual({
      expectedVersion: 7,
      id: "goal-1",
      organizationId: "org-a",
    });
    expect(result.current.feedback).toEqual({
      kind: "success",
      text: "Meta cancelada. Ela fica na lista, só para leitura.",
    });

    cancelGoal.mockResolvedValue({ changed: false });
    await act(async () => {
      await result.current.cancel(goal);
    });
    expect(result.current.feedback).toEqual({
      kind: "success",
      text: "A meta já estava cancelada.",
    });
  });

  it("o limite do plano devolve limit, avisa o erro e relê a lista", async () => {
    createGoal.mockRejectedValue(limitRefusal);
    const { result } = mount();
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.create(createInput);
    });
    expect(outcome).toBe("limit");
    expect(result.current.feedback).toEqual({
      kind: "error",
      text: goalErrorMessage(limitRefusal, "create"),
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("o CONFLICT devolve conflict e relê a lista", async () => {
    updateGoal.mockRejectedValue(conflict);
    const { result } = mount();
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.update(goal, editInput);
    });
    expect(outcome).toBe("conflict");
    expect(result.current.feedback).toEqual({
      kind: "error",
      text: goalErrorMessage(conflict, "update"),
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("uma falha comum devolve failed, avisa o erro e não relê a lista", async () => {
    const failure = new Error("boom");
    cancelGoal.mockRejectedValue(failure);
    const { result } = mount();
    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.current.cancel(goal);
    });
    expect(outcome).toBe("failed");
    expect(result.current.feedback).toEqual({
      kind: "error",
      text: goalErrorMessage(failure, "cancel"),
    });
    expect(reload).not.toHaveBeenCalled();
    expect(result.current.busy).toBeNull();
  });

  it.each([
    ["create", "create", createGoal],
    ["update", "update:goal-1", updateGoal],
    ["cancel", "cancel:goal-1", cancelGoal],
  ] as const)(
    "busy do %s é %s enquanto ele corre e volta a nulo",
    async (name, key, mock) => {
      const { result } = mount();
      const inFlight = deferred<{ changed: boolean }>();
      mock.mockReturnValueOnce(inFlight.promise);
      let pending: Promise<string> | undefined;
      act(() => {
        pending =
          name === "create"
            ? result.current.create(createInput)
            : result.current[name](goal, editInput);
      });
      expect(result.current.busy).toBe(key);
      await act(async () => {
        inFlight.resolve({ changed: true });
        await pending;
      });
      expect(result.current.busy).toBeNull();
    }
  );
});
