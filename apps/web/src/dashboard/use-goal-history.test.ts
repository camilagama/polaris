// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { goalErrorMessage } from "./goal-errors";
import { useGoalHistory } from "./use-goal-history";

const targetChanges = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { goal: { targetChanges } },
}));

const isCurrentOfReads = vi.hoisted(() => [] as Array<() => boolean>);

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (
    read: (signal: AbortSignal) => Promise<unknown>,
    options: { isCurrent: () => boolean }
  ) => {
    isCurrentOfReads.push(options.isCurrent);
    return read(new AbortController().signal);
  },
}));

const change = (previousTarget: string, newTarget: string) => ({
  changedAt: "2026-11-30T12:00:00.000Z",
  newTarget,
  previousTarget,
});

const c1 = change("1000.00", "2000.00");
const c2 = change("2000.00", "3000.00");

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

interface Props {
  goalId: string;
  organizationId: string;
  version: number;
}

const initialProps: Props = {
  goalId: "goal-1",
  organizationId: "org-1",
  version: 1,
};

async function settle(answer: Promise<unknown>, trigger: () => void) {
  await act(async () => {
    trigger();
    await answer.catch(() => undefined);
  });
}

function mount() {
  return renderHook(
    ({ goalId, organizationId, version }: Props) =>
      useGoalHistory(organizationId, goalId, version),
    { initialProps }
  );
}

beforeEach(() => {
  isCurrentOfReads.length = 0;
  targetChanges.mockReset();
});

afterEach(cleanup);

describe("useGoalHistory", () => {
  it("lê as mudanças do alvo ao abrir e mostra a lista que o servidor devolveu", async () => {
    const first = deferred<{ changes: unknown[] }>();
    targetChanges.mockReturnValueOnce(first.promise);
    const { result } = mount();
    expect(result.current.state).toEqual({
      changes: null,
      error: null,
      isLoading: true,
    });
    expect(targetChanges).toHaveBeenCalledTimes(1);
    expect(targetChanges).toHaveBeenCalledWith(
      { id: "goal-1", organizationId: "org-1" },
      { signal: expect.any(AbortSignal) }
    );
    await settle(first.promise, () => first.resolve({ changes: [c1] }));
    expect(result.current.state).toEqual({
      changes: [c1],
      error: null,
      isLoading: false,
    });
  });

  it("uma versão nova da meta lê de novo e mantém a lista anterior enquanto espera", async () => {
    targetChanges.mockResolvedValueOnce({ changes: [c1] });
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.state.changes).toEqual([c1]));
    const second = deferred<{ changes: unknown[] }>();
    targetChanges.mockReturnValueOnce(second.promise);
    rerender({ ...initialProps, version: 2 });
    expect(targetChanges).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({
      changes: [c1],
      error: null,
      isLoading: true,
    });
    await settle(second.promise, () => second.resolve({ changes: [c2, c1] }));
    expect(result.current.state).toEqual({
      changes: [c2, c1],
      error: null,
      isLoading: false,
    });
  });

  it("a resposta de uma leitura superada não sobrescreve a nova", async () => {
    const first = deferred<{ changes: unknown[] }>();
    const second = deferred<{ changes: unknown[] }>();
    targetChanges
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { result, rerender } = mount();
    rerender({ ...initialProps, version: 2 });
    expect(targetChanges).toHaveBeenCalledTimes(2);
    await settle(second.promise, () => second.resolve({ changes: [c2] }));
    await settle(first.promise, () => first.resolve({ changes: [c1] }));
    expect(result.current.state).toEqual({
      changes: [c2],
      error: null,
      isLoading: false,
    });
  });

  it("a falha de uma leitura superada não vira erro depois da resposta nova", async () => {
    const first = deferred<{ changes: unknown[] }>();
    const second = deferred<{ changes: unknown[] }>();
    targetChanges
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { result, rerender } = mount();
    rerender({ ...initialProps, version: 2 });
    await settle(second.promise, () => second.resolve({ changes: [c2] }));
    await settle(first.promise, () => first.reject(new Error("rede caiu")));
    expect(result.current.state).toEqual({
      changes: [c2],
      error: null,
      isLoading: false,
    });
  });

  it("a leitura que falha diz o erro do histórico e deixa a lista vazia", async () => {
    const cause = new Error("rede caiu");
    targetChanges.mockRejectedValueOnce(cause);
    const { result } = mount();
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    expect(result.current.state).toEqual({
      changes: null,
      error: goalErrorMessage(cause, "history"),
      isLoading: false,
    });
  });

  it("a falha de uma versão nova mantém a lista que já havia", async () => {
    targetChanges.mockResolvedValueOnce({ changes: [c1] });
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.state.changes).toEqual([c1]));
    const cause = new Error("rede caiu");
    targetChanges.mockRejectedValueOnce(cause);
    rerender({ ...initialProps, version: 2 });
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    expect(result.current.state).toEqual({
      changes: [c1],
      error: goalErrorMessage(cause, "history"),
      isLoading: false,
    });
  });

  it("refazer a leitura zera o erro, espera com isLoading e termina com a resposta nova", async () => {
    const cause = new Error("rede caiu");
    targetChanges.mockRejectedValueOnce(cause);
    const { result } = mount();
    await waitFor(() =>
      expect(result.current.state.error).toBe(
        goalErrorMessage(cause, "history")
      )
    );
    const retry = deferred<{ changes: unknown[] }>();
    targetChanges.mockReturnValueOnce(retry.promise);
    let loading: Promise<void> = Promise.resolve();
    act(() => {
      loading = result.current.load();
    });
    expect(targetChanges).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({
      changes: null,
      error: null,
      isLoading: true,
    });
    await act(async () => {
      retry.resolve({ changes: [c1] });
      await loading;
    });
    expect(result.current.state).toEqual({
      changes: [c1],
      error: null,
      isLoading: false,
    });
  });

  it("outra meta ou outra loja lê de novo com o id novo", async () => {
    targetChanges.mockResolvedValue({ changes: [c1] });
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    rerender({ ...initialProps, goalId: "goal-2" });
    expect(targetChanges).toHaveBeenCalledTimes(2);
    expect(targetChanges).toHaveBeenLastCalledWith(
      { id: "goal-2", organizationId: "org-1" },
      { signal: expect.any(AbortSignal) }
    );
    rerender({ ...initialProps, goalId: "goal-2", organizationId: "org-2" });
    expect(targetChanges).toHaveBeenCalledTimes(3);
    expect(targetChanges).toHaveBeenLastCalledWith(
      { id: "goal-2", organizationId: "org-2" },
      { signal: expect.any(AbortSignal) }
    );
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
  });

  it("fechar o histórico marca a leitura em voo como superada", () => {
    targetChanges.mockReturnValueOnce(new Promise(() => undefined));
    const { unmount } = mount();
    expect(isCurrentOfReads).toHaveLength(1);
    expect(isCurrentOfReads[0]?.()).toBe(true);
    unmount();
    expect(isCurrentOfReads[0]?.()).toBe(false);
  });
});
