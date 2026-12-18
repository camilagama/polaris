// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useExpenseCategories } from "./use-expense-categories";

const listCategories = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      listCategories: (input: unknown) => listCategories(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

const answer = (id: string) => ({ categories: [{ id }] });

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
  listCategories.mockReset();
  listCategories.mockResolvedValue(answer("one"));
});

// The screen reads the categories again after a conflict and shows the "read again" notice only when the answer is true.
// A read that a newer read overtook is not a failure: it answers true.
describe("useExpenseCategories: the answer of a reload that a newer read overtook", () => {
  it("is true, and shows no error, when the older read fails last", async () => {
    const { result } = renderHook(() => useExpenseCategories("org-a"));
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    const older = deferred<ReturnType<typeof answer>>();
    const newer = deferred<ReturnType<typeof answer>>();
    listCategories
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);
    let olderRead: Promise<boolean> = Promise.resolve(false);
    act(() => {
      olderRead = result.current.reload();
      result.current.reload();
    });

    await act(async () => {
      newer.resolve(answer("newer"));
      await newer.promise;
    });
    await act(async () => {
      older.reject(new Error("falha de teste"));
      await older.promise.catch(() => undefined);
    });

    expect(await olderRead).toBe(true);
    expect(result.current.state.error).toBeNull();
  });
});
