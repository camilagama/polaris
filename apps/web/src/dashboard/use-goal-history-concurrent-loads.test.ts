// @vitest-environment happy-dom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGoalHistory } from "./use-goal-history";

const targetChanges = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { goal: { targetChanges } },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

const change = (previousTarget: string, newTarget: string) => ({
  changedAt: "2026-11-30T12:00:00.000Z",
  newTarget,
  previousTarget,
});

const older = change("1000.00", "2000.00");
const newer = change("2000.00", "3000.00");

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  targetChanges.mockReset();
});

afterEach(cleanup);

describe("useGoalHistory: leituras seguidas e o primeiro quadro", () => {
  it("já nasce carregando: o primeiro quadro não mostra o histórico como se estivesse parado", () => {
    targetChanges.mockReturnValue(new Promise(() => undefined));
    const firstFrame: Array<{ isLoading: boolean; changes: unknown }> = [];
    renderHook(() => {
      const { state } = useGoalHistory("org-1", "goal-1", 1);
      firstFrame.push({ changes: state.changes, isLoading: state.isLoading });
      return state;
    });
    expect(firstFrame[0]).toEqual({ changes: null, isLoading: true });
  });

  it("duas leituras manuais seguidas: a resposta da primeira, que chega depois, não troca a da segunda", async () => {
    const first = deferred<{ changes: unknown[] }>();
    const second = deferred<{ changes: unknown[] }>();
    targetChanges.mockReturnValueOnce(first.promise);
    const { result } = renderHook(() => useGoalHistory("org-1", "goal-1", 1));
    expect(targetChanges).toHaveBeenCalledTimes(1);

    targetChanges.mockReturnValueOnce(second.promise);
    act(() => {
      result.current.load();
    });
    expect(targetChanges).toHaveBeenCalledTimes(2);

    await act(async () => {
      second.resolve({ changes: [older, newer] });
      await second.promise;
    });
    expect(result.current.state.changes).toEqual([older, newer]);

    await act(async () => {
      first.resolve({ changes: [older] });
      await first.promise;
    });
    expect(result.current.state).toEqual({
      changes: [older, newer],
      error: null,
      isLoading: false,
    });
  });
});
