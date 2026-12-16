// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import type { ExpenseReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { monthBounds } from "./expense-model";
import { type ExpenseFilters, useExpenseList } from "./use-expense-list";

interface ListInput {
  cursor: string | null;
  from?: string;
}

const list = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      list: (input: unknown, options: unknown) => list(input, options),
    },
  },
}));

vi.mock("../lib/browser-connection", () => ({
  browserConnection: {
    isOnline: () => true,
    mayRetryRead: () => true,
  },
}));

const november: ExpenseFilters = {
  categoryId: "",
  month: "2026-11",
  status: "active",
};
const december: ExpenseFilters = { ...november, month: "2026-12" };

const novemberFrom = monthBounds(november.month)?.from;
const decemberFrom = monthBounds(december.month)?.from;

const expenseOf = (id: string) => ({ id }) as unknown as ExpenseReadModel;

const pageOf = (ids: string[], nextCursor: string | null) => ({
  count: ids.length,
  expenses: ids.map(expenseOf),
  nextCursor,
  total: "9.00",
  totalsByCategory: [],
});

const passingFailure = () => new ORPCError("SERVICE_UNAVAILABLE");

const idsOf = (hook: {
  result: { current: { state: { expenses: ExpenseReadModel[] } } };
}) => hook.result.current.state.expenses.map(({ id }) => id);

/** The reads asked for a month, by the cursor of each. */
function callsOf(from: string | undefined) {
  return list.mock.calls
    .map(([input]) => input as ListInput)
    .filter((input) => input.from === from)
    .map((input) => input.cursor);
}

async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function mountList(filters: ExpenseFilters = november) {
  return renderHook(({ current }) => useExpenseList("org-a", current), {
    initialProps: { current: filters },
  });
}

async function moveTo(
  hook: ReturnType<typeof mountList>,
  filters: ExpenseFilters
) {
  hook.rerender({ current: filters });
  await settle();
}

const PAST_EVERY_WAIT_MS = 10_000;

beforeEach(() => {
  vi.useFakeTimers();
  list.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("a read of the list that the screen no longer wants", () => {
  it("is not asked again when the month changes during the wait for the second try", async () => {
    list.mockImplementation((input: ListInput) =>
      input.from === novemberFrom && callsOf(novemberFrom).length === 1
        ? Promise.reject(passingFailure())
        : Promise.resolve(pageOf(["x"], null))
    );
    const hook = mountList();
    await settle();
    expect(callsOf(novemberFrom)).toEqual([null]);

    await moveTo(hook, december);
    await settle(PAST_EVERY_WAIT_MS);

    expect(callsOf(novemberFrom)).toEqual([null]);
    expect(callsOf(decemberFrom)).toEqual([null]);
    expect(hook.result.current.state.error).toBeNull();
    expect(hook.result.current.state.isLoading).toBe(false);
    expect(idsOf(hook)).toEqual(["x"]);
  });

  it("is not asked again by Carregar mais, and Carregar mais of the new month works", async () => {
    list.mockImplementation((input: ListInput) => {
      if (input.from === novemberFrom && input.cursor === "n1") {
        return Promise.reject(passingFailure());
      }
      if (input.from === novemberFrom) {
        return Promise.resolve(pageOf(["n0"], "n1"));
      }
      return Promise.resolve(
        input.cursor === "d1" ? pageOf(["d2"], null) : pageOf(["d1x"], "d1")
      );
    });
    const hook = mountList();
    await settle();
    act(() => {
      hook.result.current.loadMore();
    });
    await settle();
    expect(callsOf(novemberFrom)).toEqual([null, "n1"]);

    await moveTo(hook, december);
    await settle(PAST_EVERY_WAIT_MS);

    expect(callsOf(novemberFrom)).toEqual([null, "n1"]);
    expect(idsOf(hook)).toEqual(["d1x"]);
    expect(hook.result.current.state.error).toBeNull();
    expect(hook.result.current.state.isLoadingMore).toBe(false);

    act(() => {
      hook.result.current.loadMore();
    });
    await settle(PAST_EVERY_WAIT_MS);

    expect(callsOf(decemberFrom)).toEqual([null, "d1"]);
    expect(idsOf(hook)).toEqual(["d1x", "d2"]);
    expect(hook.result.current.state.error).toBeNull();
  });

  it("lets Carregar mais of the new month go out without waiting for the rest of the old wait", async () => {
    list.mockImplementation((input: ListInput) => {
      if (input.from === novemberFrom && input.cursor === "n1") {
        return Promise.reject(passingFailure());
      }
      if (input.from === novemberFrom) {
        return Promise.resolve(pageOf(["n0"], "n1"));
      }
      return Promise.resolve(
        input.cursor === "d1" ? pageOf(["d2"], null) : pageOf(["d1x"], "d1")
      );
    });
    const hook = mountList();
    await settle();
    act(() => {
      hook.result.current.loadMore();
    });
    await settle(100);
    expect(callsOf(novemberFrom)).toEqual([null, "n1"]);

    await moveTo(hook, december);
    act(() => {
      hook.result.current.loadMore();
    });
    await settle(300);

    expect(callsOf(decemberFrom)).toEqual([null, "d1"]);
    expect(idsOf(hook)).toEqual(["d1x", "d2"]);
    expect(callsOf(novemberFrom)).toEqual([null, "n1"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is not asked again by the re-read of the pages when the filter changes", async () => {
    let novemberStarts = 0;
    list.mockImplementation((input: ListInput) => {
      if (input.from === novemberFrom) {
        novemberStarts += 1;
        return novemberStarts === 1
          ? Promise.resolve(pageOf(["n0"], null))
          : Promise.reject(passingFailure());
      }
      return Promise.resolve(pageOf(["d0"], null));
    });
    const hook = mountList();
    await settle();
    act(() => {
      hook.result.current.refreshKeepingPages();
    });
    await settle();
    expect(callsOf(novemberFrom)).toEqual([null, null]);

    await moveTo(hook, december);
    await settle(PAST_EVERY_WAIT_MS);

    expect(callsOf(novemberFrom)).toEqual([null, null]);
    expect(idsOf(hook)).toEqual(["d0"]);
    expect(hook.result.current.state.error).toBeNull();
  });

  it("has its signal cancelled and shows no error", async () => {
    const signals: Record<string, AbortSignal> = {};
    list.mockImplementation(
      (input: ListInput, options: { signal: AbortSignal }) => {
        if (input.from === novemberFrom) {
          signals.november = options.signal;
          return new Promise((_resolve, reject) => {
            options.signal.addEventListener("abort", () =>
              reject(options.signal.reason)
            );
          });
        }
        return Promise.resolve(pageOf(["d0"], null));
      }
    );
    const hook = mountList();
    await settle();
    expect(signals.november?.aborted).toBe(false);

    await moveTo(hook, december);
    await settle(1000);

    expect(signals.november?.aborted).toBe(true);
    expect(hook.result.current.state.error).toBeNull();
    expect(hook.result.current.state.isLoading).toBe(false);
    expect(idsOf(hook)).toEqual(["d0"]);
  });
});

describe("a read of the list that is still wanted", () => {
  it("tries again after a passing failure and shows the list", async () => {
    let asked = 0;
    list.mockImplementation(() => {
      asked += 1;
      return asked === 1
        ? Promise.reject(passingFailure())
        : Promise.resolve(pageOf(["n0"], null));
    });
    const hook = mountList();
    await settle();
    expect(hook.result.current.state.isLoading).toBe(true);

    await settle(PAST_EVERY_WAIT_MS);

    expect(asked).toBe(2);
    expect(hook.result.current.state.error).toBeNull();
    expect(idsOf(hook)).toEqual(["n0"]);
  });
});
