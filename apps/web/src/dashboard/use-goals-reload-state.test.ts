// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useGoals } from "./use-goals";

const listGoals = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { goal: { list: listGoals } },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

const goalOf = (id: string) => ({ id }) as unknown as GoalReadModel;

beforeEach(() => {
  listGoals.mockReset();
});

afterEach(cleanup);

describe("useGoals: primeiro quadro e releitura depois de uma falha", () => {
  it("já nasce carregando: o primeiro quadro não diz que não há metas", () => {
    listGoals.mockReturnValue(new Promise(() => undefined));
    const firstFrame: Array<{ goals: number; isLoading: boolean }> = [];
    renderHook(() => {
      const { state } = useGoals("org-a");
      firstFrame.push({
        goals: state.goals.length,
        isLoading: state.isLoading,
      });
      return state;
    });
    expect(firstFrame[0]).toEqual({ goals: 0, isLoading: true });
  });

  it("ler de novo depois de uma falha tira o erro da tela enquanto espera", async () => {
    listGoals.mockRejectedValueOnce(new Error("sem resposta"));
    const { result } = renderHook(() => useGoals("org-a"));
    await waitFor(() => expect(result.current.state.error).not.toBeNull());
    expect(result.current.state.isLoading).toBe(false);

    listGoals.mockReturnValueOnce(new Promise(() => undefined));
    act(() => {
      result.current.reload();
    });
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.isLoading).toBe(true);
  });

  it("a releitura que conclui depois da falha deixa as metas novas e nenhum erro", async () => {
    listGoals.mockRejectedValueOnce(new Error("sem resposta"));
    const { result } = renderHook(() => useGoals("org-a"));
    await waitFor(() => expect(result.current.state.error).not.toBeNull());

    listGoals.mockResolvedValueOnce({ goals: [goalOf("goal-1")] });
    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.goals.map(({ id }) => id)).toEqual(["goal-1"]);
  });
});
