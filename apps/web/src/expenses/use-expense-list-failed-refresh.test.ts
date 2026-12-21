// @vitest-environment happy-dom
import type { ExpenseReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ExpenseFilters, useExpenseList } from "./use-expense-list";

const list = vi.fn();
const isCurrentOfReads: Array<() => boolean> = [];

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      list: (input: unknown) => list(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (
    read: (signal: AbortSignal) => Promise<unknown>,
    options: { isCurrent: () => boolean }
  ) => {
    isCurrentOfReads.push(options.isCurrent);
    return read(new AbortController().signal);
  },
}));

const november: ExpenseFilters = {
  categoryId: "",
  month: "2026-11",
  status: "active",
};
const december: ExpenseFilters = { ...november, month: "2026-12" };

const expenseOf = (id: string) => ({ id }) as unknown as ExpenseReadModel;

const pageOf = (id: string, nextCursor: string | null) => ({
  count: 1,
  expenses: [expenseOf(id)],
  nextCursor,
  total: "1.00",
  totalsByCategory: [],
});

const failure = { code: "INTERNAL_SERVER_ERROR" };

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(cleanup);

beforeEach(() => {
  list.mockReset();
  isCurrentOfReads.length = 0;
});

async function twoPagesOnScreen() {
  list
    .mockResolvedValueOnce(pageOf("p1", "c1"))
    .mockResolvedValueOnce(pageOf("p2", "c2"));
  const mounted = renderHook(
    ({ filters }) => useExpenseList("org-a", filters),
    { initialProps: { filters: november } }
  );
  await waitFor(() =>
    expect(mounted.result.current.state.isLoading).toBe(false)
  );
  await act(async () => {
    await mounted.result.current.loadMore();
  });
  expect(mounted.result.current.state.expenses).toHaveLength(2);
  list.mockClear();
  return mounted;
}

describe("useExpenseList: a refresh that fails", () => {
  it("answers false", async () => {
    const mounted = await twoPagesOnScreen();
    list.mockRejectedValueOnce(failure);

    let answer: boolean | undefined;
    await act(async () => {
      answer = await mounted.result.current.refresh();
    });

    expect(answer).toBe(false);
    expect(mounted.result.current.state.error).not.toBeNull();
  });

  it("keeps the cursor of the page on screen for Carregar mais", async () => {
    const mounted = await twoPagesOnScreen();
    list.mockRejectedValueOnce(failure);
    await act(async () => {
      await mounted.result.current.refresh();
    });
    list.mockResolvedValueOnce(pageOf("p3", null));

    await act(async () => {
      await mounted.result.current.loadMore();
    });

    expect(list).toHaveBeenCalledTimes(2);
    expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: "c2" })
    );
  });

  it("keeps the count of pages on screen for the next re-read", async () => {
    const mounted = await twoPagesOnScreen();
    list.mockRejectedValueOnce(failure);
    await act(async () => {
      await mounted.result.current.refresh();
    });
    list
      .mockResolvedValueOnce(pageOf("p1", "c1"))
      .mockResolvedValueOnce(pageOf("p2", "c2"));

    await act(async () => {
      await mounted.result.current.refreshKeepingPages();
    });

    expect(list).toHaveBeenCalledTimes(3);
    expect(mounted.result.current.state.expenses).toHaveLength(2);
  });
});

describe("useExpenseList: a first read of a new filter that fails", () => {
  it("leaves no cursor of the old filter for Carregar mais", async () => {
    const mounted = await twoPagesOnScreen();
    list.mockRejectedValueOnce(failure);
    mounted.rerender({ filters: december });
    await waitFor(() =>
      expect(mounted.result.current.state.error).not.toBeNull()
    );
    list.mockClear();

    await act(async () => {
      await mounted.result.current.loadMore();
    });

    expect(list).not.toHaveBeenCalled();
  });
});

describe("useExpenseList: refresh", () => {
  it("keeps the rows on screen while it reads again", async () => {
    const mounted = await twoPagesOnScreen();
    const reading = deferred<ReturnType<typeof pageOf>>();
    list.mockReturnValueOnce(reading.promise);

    let refreshing: Promise<boolean> = Promise.resolve(false);
    act(() => {
      refreshing = mounted.result.current.refresh();
    });

    expect(mounted.result.current.state.isLoading).toBe(true);
    expect(mounted.result.current.state.expenses).toHaveLength(2);

    await act(async () => {
      reading.resolve(pageOf("p1", null));
      await refreshing;
    });
    expect(mounted.result.current.state.expenses).toHaveLength(1);
  });
});

describe("useExpenseList: refreshKeepingPages", () => {
  it("hands the new cursor to Carregar mais", async () => {
    list.mockResolvedValueOnce(pageOf("p1", "c1"));
    const { result } = renderHook(() => useExpenseList("org-a", november));
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    list.mockResolvedValueOnce(pageOf("p1", "c1-after-save"));
    await act(async () => {
      await result.current.refreshKeepingPages();
    });
    list.mockClear();
    list.mockResolvedValueOnce(pageOf("p2", null));

    await act(async () => {
      await result.current.loadMore();
    });

    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ cursor: "c1-after-save" })
    );
  });
});

describe("useExpenseList: Carregar mais queued behind another read", () => {
  it("is dropped when the filter changed before its turn", async () => {
    list.mockResolvedValueOnce(pageOf("p1", "c1"));
    const mounted = renderHook(
      ({ filters }) => useExpenseList("org-a", filters),
      { initialProps: { filters: november } }
    );
    await waitFor(() =>
      expect(mounted.result.current.state.isLoading).toBe(false)
    );
    const reading = deferred<ReturnType<typeof pageOf>>();
    list.mockClear();
    list.mockReturnValueOnce(reading.promise);
    let refreshing: Promise<void> = Promise.resolve();
    let loadingMore: Promise<void> = Promise.resolve();
    await act(async () => {
      refreshing = mounted.result.current.refreshKeepingPages();
      loadingMore = mounted.result.current.loadMore();
      await Promise.resolve();
    });
    list.mockResolvedValueOnce(pageOf("d1", "dc1"));
    mounted.rerender({ filters: december });
    await waitFor(() =>
      expect(mounted.result.current.state.expenses[0]).toEqual(expenseOf("d1"))
    );

    await act(async () => {
      reading.resolve(pageOf("n1", null));
      await refreshing;
      await loadingMore;
    });

    expect(list).toHaveBeenCalledTimes(2);
    expect(mounted.result.current.state.isLoadingMore).toBe(false);
  });
});

describe("useExpenseList: leaving the screen", () => {
  it("makes the read in flight stop being wanted", () => {
    const reading = deferred<ReturnType<typeof pageOf>>();
    list.mockReturnValueOnce(reading.promise);
    const mounted = renderHook(() => useExpenseList("org-a", november));
    expect(isCurrentOfReads).toHaveLength(1);
    expect(isCurrentOfReads[0]?.()).toBe(true);

    mounted.unmount();

    expect(isCurrentOfReads[0]?.()).toBe(false);
  });
});
