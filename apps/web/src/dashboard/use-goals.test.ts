// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { goalErrorMessage } from "./goal-errors";
import { useGoals } from "./use-goals";

const listGoals = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: {
      list: (input: unknown, options: unknown) => listGoals(input, options),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

const goalOf = (id: string) => ({ id }) as unknown as GoalReadModel;

const answer = (...ids: string[]) => ({ goals: ids.map(goalOf) });

const idsOf = (goals: readonly GoalReadModel[]) => goals.map(({ id }) => id);

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

afterEach(cleanup);

beforeEach(() => {
  listGoals.mockReset();
  listGoals.mockResolvedValue(answer("goal-1"));
});

describe("useGoals", () => {
  it("lê tudo na primeira vez: carrega, mostra as metas e pede status all da loja", async () => {
    const { result } = renderHook(() => useGoals("org-a"));
    expect(result.current.state).toEqual({
      error: null,
      goals: [],
      isLoading: true,
    });
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    expect(listGoals).toHaveBeenCalledTimes(1);
    expect(listGoals.mock.calls[0]?.[0]).toEqual({
      organizationId: "org-a",
      status: "all",
    });
    expect(idsOf(result.current.state.goals)).toEqual(["goal-1"]);
    expect(result.current.state.error).toBeNull();
  });

  it("a resposta velha que chega depois de um reload não troca a lista da nova", async () => {
    const first = deferred<ReturnType<typeof answer>>();
    listGoals.mockReturnValueOnce(first.promise);
    const { result } = renderHook(() => useGoals("org-a"));
    await waitFor(() => expect(listGoals).toHaveBeenCalledTimes(1));

    listGoals.mockResolvedValueOnce(answer("new-goal"));
    await act(async () => {
      await result.current.reload();
    });
    expect(idsOf(result.current.state.goals)).toEqual(["new-goal"]);

    await act(async () => {
      first.resolve(answer("old-goal"));
      await first.promise;
    });
    expect(idsOf(result.current.state.goals)).toEqual(["new-goal"]);
    expect(result.current.state.isLoading).toBe(false);
  });

  it("a falha da resposta velha também não grava erro", async () => {
    const first = deferred<ReturnType<typeof answer>>();
    listGoals.mockReturnValueOnce(first.promise);
    const { result } = renderHook(() => useGoals("org-a"));
    await waitFor(() => expect(listGoals).toHaveBeenCalledTimes(1));

    listGoals.mockResolvedValueOnce(answer("new-goal"));
    await act(async () => {
      await result.current.reload();
    });
    await act(async () => {
      first.reject(new Error("late failure"));
      await first.promise.catch(() => undefined);
    });
    expect(result.current.state.error).toBeNull();
    expect(idsOf(result.current.state.goals)).toEqual(["new-goal"]);
  });

  it("a falha depois de lista lida mantém a lista, põe o erro de carregar e para de carregar", async () => {
    const { result } = renderHook(() => useGoals("org-a"));
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    expect(idsOf(result.current.state.goals)).toEqual(["goal-1"]);

    const failure = new Error("boom");
    listGoals.mockRejectedValueOnce(failure);
    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.state.error).toBe(goalErrorMessage(failure, "load"));
    expect(result.current.state.isLoading).toBe(false);
    expect(idsOf(result.current.state.goals)).toEqual(["goal-1"]);
  });
});
