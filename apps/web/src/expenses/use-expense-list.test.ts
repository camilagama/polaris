// @vitest-environment happy-dom
import type { ExpenseReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { monthBounds } from "./expense-model";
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

const ORGANIZATION_ID = "org-a";

const november: ExpenseFilters = {
  categoryId: "",
  month: "2026-11",
  status: "active",
};

const expenseOf = (id: string) => ({ id }) as unknown as ExpenseReadModel;

const idsOf = (expenses: readonly ExpenseReadModel[]) =>
  expenses.map(({ id }) => id);

interface PageOptions {
  count?: number;
  nextCursor?: string | null;
  total?: string;
}

const pageOf = (
  expenses: ExpenseReadModel[],
  { count = expenses.length, nextCursor = null, total = "0.00" }: PageOptions
) => ({ count, expenses, nextCursor, total, totalsByCategory: [] });

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

const cause = new Error("falha de teste");

function mountList(filters: ExpenseFilters = november) {
  return renderHook(({ current }) => useExpenseList(ORGANIZATION_ID, current), {
    initialProps: { current: filters },
  });
}

afterEach(cleanup);

beforeEach(() => {
  list.mockReset();
  list.mockResolvedValue(pageOf([expenseOf("e1")], { total: "10.00" }));
});

describe("useExpenseList: primeira leitura", () => {
  it("starts loading with nothing and asks for the first page of the month", async () => {
    const pending = deferred<ReturnType<typeof pageOf>>();
    list.mockReturnValueOnce(pending.promise);
    const { result } = mountList();
    expect(result.current.state.isLoading).toBe(true);
    expect(result.current.state.expenses).toEqual([]);
    expect(result.current.state.total).toBe("0.00");
    const bounds = monthBounds("2026-11");
    expect(bounds).not.toBeNull();
    expect(list).toHaveBeenCalledTimes(1);
    expect(list.mock.calls[0]?.[0]).toEqual({
      categoryId: null,
      cursor: null,
      from: bounds?.from,
      limit: 50,
      organizationId: ORGANIZATION_ID,
      status: "active",
      to: bounds?.to,
    });
    await act(async () => {
      pending.resolve(pageOf([], {}));
      await pending.promise;
    });
  });

  it("asks for the chosen category and turns the answer into the state", async () => {
    list.mockResolvedValueOnce({
      count: 7,
      expenses: [expenseOf("e1"), expenseOf("e2")],
      nextCursor: "n1",
      total: "123.45",
      totalsByCategory: [],
    });
    const { result } = mountList({ ...november, categoryId: "c1" });
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    expect(list.mock.calls[0]?.[0]).toMatchObject({ categoryId: "c1" });
    expect(result.current.state).toEqual({
      count: 7,
      error: null,
      expenses: [expenseOf("e1"), expenseOf("e2")],
      isLoading: false,
      isLoadingMore: false,
      nextCursor: "n1",
      total: "123.45",
      totalsByCategory: [],
    });
  });
});

describe("useExpenseList: filtro novo", () => {
  it("starts over from nothing when the month changes", async () => {
    const { result, rerender } = mountList();
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    expect(idsOf(result.current.state.expenses)).toEqual(["e1"]);
    const pending = deferred<ReturnType<typeof pageOf>>();
    list.mockReturnValueOnce(pending.promise);
    rerender({ current: { ...november, month: "2026-10" } });
    expect(result.current.state.expenses).toEqual([]);
    expect(result.current.state.isLoading).toBe(true);
    expect(result.current.state.total).toBe("0.00");
    await act(async () => {
      pending.resolve(pageOf([expenseOf("o1")], { total: "5.00" }));
      await pending.promise;
    });
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    expect(idsOf(result.current.state.expenses)).toEqual(["o1"]);
  });
});

describe("useExpenseList: resposta velha", () => {
  it("keeps the newer month when the older one answers last", async () => {
    const older = deferred<ReturnType<typeof pageOf>>();
    const newer = deferred<ReturnType<typeof pageOf>>();
    list.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const { result, rerender } = mountList();
    rerender({ current: { ...november, month: "2026-10" } });
    expect(list).toHaveBeenCalledTimes(2);
    await act(async () => {
      newer.resolve(pageOf([expenseOf("b1")], { total: "2.00" }));
      await newer.promise;
    });
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    await act(async () => {
      older.resolve(pageOf([expenseOf("a1")], { total: "1.00" }));
      await older.promise;
    });
    expect(idsOf(result.current.state.expenses)).toEqual(["b1"]);
    expect(result.current.state.total).toBe("2.00");
  });

  it("does not show the error of an older month that fails last", async () => {
    const older = deferred<ReturnType<typeof pageOf>>();
    const newer = deferred<ReturnType<typeof pageOf>>();
    list.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const { result, rerender } = mountList();
    rerender({ current: { ...november, month: "2026-10" } });
    await act(async () => {
      newer.resolve(pageOf([expenseOf("b1")], { total: "2.00" }));
      await newer.promise;
    });
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    await act(async () => {
      older.reject(cause);
      await older.promise.catch(() => undefined);
    });
    expect(result.current.state.error).toBeNull();
    expect(idsOf(result.current.state.expenses)).toEqual(["b1"]);
  });
});

describe("useExpenseList: carregar mais", () => {
  it("reads nothing when there is no cursor", async () => {
    const { result } = mountList();
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    expect(result.current.state.nextCursor).toBeNull();
    list.mockClear();
    await act(async () => {
      await result.current.loadMore();
    });
    expect(list).not.toHaveBeenCalled();
    expect(idsOf(result.current.state.expenses)).toEqual(["e1"]);
  });
});
