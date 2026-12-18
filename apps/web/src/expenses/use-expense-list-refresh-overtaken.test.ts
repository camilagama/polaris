// @vitest-environment happy-dom
import type { ExpenseReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ExpenseFilters, useExpenseList } from "./use-expense-list";

const list = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      list: (input: unknown) => list(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

const november: ExpenseFilters = {
  categoryId: "",
  month: "2026-11",
  status: "active",
};

const expenseOf = (id: string) => ({ id }) as unknown as ExpenseReadModel;

const pageOf = (id: string) => ({
  count: 1,
  expenses: [expenseOf(id)],
  nextCursor: null,
  total: "1.00",
  totalsByCategory: [],
});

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
  list.mockReset();
  list.mockResolvedValue(pageOf("e1"));
});

// The screen reads the list again after a save or a delete and, when the answer is "the list was read", shows the
// "the list was read again" notice. A read that a newer read overtook is not a failure: it answers true.
describe("useExpenseList: the answer of a refresh that a newer read overtook", () => {
  it("is true when the older read answers last", async () => {
    const { result } = renderHook(() => useExpenseList("org-a", november));
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    const older = deferred<ReturnType<typeof pageOf>>();
    const newer = deferred<ReturnType<typeof pageOf>>();
    list.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    let olderRead: Promise<boolean> = Promise.resolve(false);
    let newerRead: Promise<boolean> = Promise.resolve(false);
    act(() => {
      olderRead = result.current.refresh();
      newerRead = result.current.refresh();
    });

    await act(async () => {
      newer.resolve(pageOf("b1"));
      await newer.promise;
    });
    await act(async () => {
      older.resolve(pageOf("a1"));
      await older.promise;
    });

    expect(await newerRead).toBe(true);
    expect(await olderRead).toBe(true);
  });

  it("is true, and shows no error, when the older read fails last", async () => {
    const { result } = renderHook(() => useExpenseList("org-a", november));
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    const older = deferred<ReturnType<typeof pageOf>>();
    const newer = deferred<ReturnType<typeof pageOf>>();
    list.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    let olderRead: Promise<boolean> = Promise.resolve(false);
    act(() => {
      olderRead = result.current.refresh();
      result.current.refresh();
    });

    await act(async () => {
      newer.resolve(pageOf("b1"));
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
