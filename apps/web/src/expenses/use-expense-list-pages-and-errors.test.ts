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

const idsOf = (expenses: readonly ExpenseReadModel[]) =>
  expenses.map(({ id }) => id);

const pageOf = (ids: string[], nextCursor: string | null, total = "9.00") => ({
  count: 5,
  expenses: ids.map(expenseOf),
  nextCursor,
  total,
  totalsByCategory: [],
});

type Page = ReturnType<typeof pageOf>;

/** The three pages of the month, by the cursor that asks for them. */
const PAGES: Record<string, Page> = {
  c1: pageOf(["e3", "e4"], "c2"),
  c2: pageOf(["e5"], null),
  start: pageOf(["e1", "e2"], "c1"),
};

function answerByCursor(pages: Record<string, Page>) {
  list.mockImplementation((input: { cursor: string | null }) =>
    Promise.resolve(pages[input.cursor ?? "start"])
  );
}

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
  return renderHook(({ current }) => useExpenseList("org-a", current), {
    initialProps: { current: filters },
  });
}

async function mountLoaded() {
  const hook = mountList();
  await waitFor(() => expect(hook.result.current.state.isLoading).toBe(false));
  return hook;
}

afterEach(cleanup);

beforeEach(() => {
  list.mockReset();
  answerByCursor(PAGES);
});

describe("the first read of the list when it fails", () => {
  it("says it could not load the expenses and stops loading", async () => {
    list.mockReset();
    list.mockRejectedValueOnce(cause);

    const { result } = mountList();
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));

    expect(result.current.state.error).toBe(
      "Não foi possível carregar as despesas. Tente novamente."
    );
    expect(result.current.state.isLoadingMore).toBe(false);
  });
});

describe("Carregar mais", () => {
  it("asks for the page after the cursor, says so while it reads, and adds the rows to the ones shown", async () => {
    const { result } = await mountLoaded();
    const pending = deferred<Page>();
    list.mockReturnValueOnce(pending.promise);

    act(() => {
      result.current.loadMore().catch(() => undefined);
    });

    await waitFor(() => expect(result.current.state.isLoadingMore).toBe(true));
    expect(list.mock.calls.at(-1)?.[0]).toMatchObject({ cursor: "c1" });
    await act(async () => {
      pending.resolve(PAGES.c1 as Page);
      await pending.promise;
    });
    expect(result.current.state.isLoadingMore).toBe(false);
    expect(idsOf(result.current.state.expenses)).toEqual([
      "e1",
      "e2",
      "e3",
      "e4",
    ]);
    expect(result.current.state.nextCursor).toBe("c2");
  });

  it("keeps the rows, says it could not load them and stops reading when the page fails", async () => {
    const { result } = await mountLoaded();
    list.mockRejectedValueOnce(cause);

    await act(async () => {
      await result.current.loadMore();
    });

    expect(result.current.state.error).toBe(
      "Não foi possível carregar as despesas. Tente novamente."
    );
    expect(result.current.state.isLoadingMore).toBe(false);
    expect(idsOf(result.current.state.expenses)).toEqual(["e1", "e2"]);
  });

  it("says nothing of a page that fails after the filter changed", async () => {
    const { result, rerender } = await mountLoaded();
    const pending = deferred<Page>();
    list.mockReturnValueOnce(pending.promise);
    list.mockImplementation((input: { from?: string }) =>
      Promise.resolve(
        input.from?.startsWith("2026-10")
          ? pageOf(["o1", "o2"], null)
          : PAGES.start
      )
    );
    let more: Promise<void> = Promise.resolve();
    act(() => {
      more = result.current.loadMore().catch(() => undefined);
    });
    await waitFor(() => expect(result.current.state.isLoadingMore).toBe(true));

    rerender({ current: { ...november, month: "2026-10" } });
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    await act(async () => {
      pending.reject(cause);
      await more;
    });

    expect(result.current.state.error).toBeNull();
    expect(idsOf(result.current.state.expenses)).toEqual(["o1", "o2"]);
  });
});

describe("Atualizar", () => {
  it("stops saying it is reading one more page when a page was on its way", async () => {
    const { result } = await mountLoaded();
    const morePending = deferred<Page>();
    list.mockReturnValueOnce(morePending.promise);
    act(() => {
      result.current.loadMore().catch(() => undefined);
    });
    await waitFor(() => expect(result.current.state.isLoadingMore).toBe(true));
    const refreshPending = deferred<Page>();
    list.mockReturnValueOnce(refreshPending.promise);

    act(() => {
      result.current.refresh().catch(() => undefined);
    });

    expect(result.current.state.isLoadingMore).toBe(false);
    expect(result.current.state.isLoading).toBe(true);
    await act(async () => {
      refreshPending.resolve(pageOf(["e9"], null));
      morePending.resolve(PAGES.c1 as Page);
      await refreshPending.promise;
      await morePending.promise;
    });
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    expect(idsOf(result.current.state.expenses)).toEqual(["e9"]);
    expect(result.current.state.isLoadingMore).toBe(false);
    expect(result.current.state.nextCursor).toBeNull();
  });
});
