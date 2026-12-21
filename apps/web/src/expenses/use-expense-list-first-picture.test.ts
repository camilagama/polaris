// @vitest-environment happy-dom
import { cleanup, renderHook } from "@testing-library/react";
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

afterEach(cleanup);

beforeEach(() => {
  list.mockReset();
  // the server never answers: only what the screen is given before any answer is looked at
  list.mockReturnValue(new Promise(() => undefined));
});

// The browser may paint the first render before the read starts: that picture must be the skeleton of the list
// ("Lendo…"), never the empty list ("Nenhuma despesa") for a month that has not been read yet.
describe("useExpenseList: the first picture of the list", () => {
  it("is loading, with no rows and no 'load more' in progress, before the first read answers", () => {
    const pictures: Array<{
      expenses: number;
      isLoading: boolean;
      isLoadingMore: boolean;
    }> = [];
    renderHook(() => {
      const { state } = useExpenseList("org-a", november);
      pictures.push({
        expenses: state.expenses.length,
        isLoading: state.isLoading,
        isLoadingMore: state.isLoadingMore,
      });
      return state;
    });

    expect(pictures[0]).toEqual({
      expenses: 0,
      isLoading: true,
      isLoadingMore: false,
    });
  });
});
