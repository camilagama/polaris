// @vitest-environment happy-dom
import type {
  ExpenseCategoryTotalReadModel,
  ExpenseReadModel,
} from "@polaris/contracts";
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

const ORGANIZATION = "org-a";
const RENT = "0199c2d0-0000-7000-8000-00000000c001";
const ENERGY = "0199c2d0-0000-7000-8000-00000000c002";

const november: ExpenseFilters = {
  categoryId: "",
  month: "2026-11",
  status: "active",
};

const expenseOf = (id: string) => ({ id }) as unknown as ExpenseReadModel;

const categoryTotal = (
  categoryId: string,
  count: number,
  total: string
): ExpenseCategoryTotalReadModel => ({ categoryId, count, total });

interface Answer {
  count: number;
  expenses: ExpenseReadModel[];
  nextCursor: string | null;
  total: string;
  totalsByCategory: ExpenseCategoryTotalReadModel[];
}

const answerOf = (
  ids: string[],
  nextCursor: string | null,
  figures: Pick<Answer, "count" | "total" | "totalsByCategory">
): Answer => ({
  ...figures,
  expenses: ids.map(expenseOf),
  nextCursor,
});

const idsOf = (rows: ExpenseReadModel[]) => rows.map((row) => row.id);

afterEach(cleanup);

beforeEach(() => {
  list.mockReset();
});

describe("useExpenseList: the filter the shopkeeper chose is what the server is asked", () => {
  it.each(["active", "voided"] as const)(
    "reads the %s expenses",
    async (status) => {
      list.mockResolvedValue(
        answerOf(["e1"], null, {
          count: 1,
          total: "10.00",
          totalsByCategory: [],
        })
      );

      const { result } = renderHook(() =>
        useExpenseList(ORGANIZATION, { ...november, status })
      );
      await waitFor(() => expect(result.current.state.isLoading).toBe(false));

      expect(list).toHaveBeenCalledTimes(1);
      expect(list.mock.calls[0]?.[0]).toMatchObject({
        organizationId: ORGANIZATION,
        status,
      });
    }
  );
});

describe("useExpenseList: the figures on screen are the ones of the last answer", () => {
  it("takes the count, the total and the totals by category of the page that Carregar mais adds", async () => {
    list
      .mockResolvedValueOnce(
        answerOf(["e1", "e2"], "cursor-1", {
          count: 3,
          total: "30.00",
          totalsByCategory: [categoryTotal(RENT, 3, "30.00")],
        })
      )
      .mockResolvedValueOnce(
        answerOf(["e3", "e4"], null, {
          count: 4,
          total: "42.50",
          totalsByCategory: [
            categoryTotal(RENT, 3, "30.00"),
            categoryTotal(ENERGY, 1, "12.50"),
          ],
        })
      );
    const { result } = renderHook(() => useExpenseList(ORGANIZATION, november));
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));

    await act(async () => {
      await result.current.loadMore();
    });

    expect(idsOf(result.current.state.expenses)).toEqual([
      "e1",
      "e2",
      "e3",
      "e4",
    ]);
    expect(result.current.state.count).toBe(4);
    expect(result.current.state.total).toBe("42.50");
    expect(result.current.state.totalsByCategory).toEqual([
      categoryTotal(RENT, 3, "30.00"),
      categoryTotal(ENERGY, 1, "12.50"),
    ]);
  });

  it("swaps the rows and the figures when the pages are read again after a save, and keeps Carregar mais", async () => {
    list
      .mockResolvedValueOnce(
        answerOf(["e1", "e2"], "cursor-1", {
          count: 4,
          total: "40.00",
          totalsByCategory: [categoryTotal(RENT, 4, "40.00")],
        })
      )
      .mockResolvedValueOnce(
        answerOf(["e3", "e4"], null, {
          count: 4,
          total: "40.00",
          totalsByCategory: [categoryTotal(RENT, 4, "40.00")],
        })
      );
    const { result } = renderHook(() => useExpenseList(ORGANIZATION, november));
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    await act(async () => {
      await result.current.loadMore();
    });
    expect(result.current.state.nextCursor).toBeNull();

    list
      .mockResolvedValueOnce(
        answerOf(["e1", "e2"], "cursor-1", {
          count: 6,
          total: "65.00",
          totalsByCategory: [
            categoryTotal(RENT, 4, "40.00"),
            categoryTotal(ENERGY, 2, "25.00"),
          ],
        })
      )
      .mockResolvedValueOnce(
        answerOf(["e5", "e3"], "cursor-2", {
          count: 6,
          total: "65.00",
          totalsByCategory: [
            categoryTotal(RENT, 4, "40.00"),
            categoryTotal(ENERGY, 2, "25.00"),
          ],
        })
      );
    await act(async () => {
      await result.current.refreshKeepingPages();
    });

    expect(idsOf(result.current.state.expenses)).toEqual([
      "e1",
      "e2",
      "e5",
      "e3",
    ]);
    expect(result.current.state.count).toBe(6);
    expect(result.current.state.total).toBe("65.00");
    expect(result.current.state.totalsByCategory).toEqual([
      categoryTotal(RENT, 4, "40.00"),
      categoryTotal(ENERGY, 2, "25.00"),
    ]);
    expect(result.current.state.nextCursor).toBe("cursor-2");
  });
});
