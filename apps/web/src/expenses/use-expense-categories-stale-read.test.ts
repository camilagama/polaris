// @vitest-environment happy-dom
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expenseErrorMessage } from "./expense-errors";
import { useExpenseCategories } from "./use-expense-categories";

const listCategories = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    expense: {
      listCategories: (input: unknown, options: unknown) =>
        listCategories(input, options),
    },
  },
}));

type Status = "active" | "archived";

const categoryOf = (id: string, name = id, status: Status = "active") =>
  ({ id, name, status }) as unknown as ExpenseCategoryReadModel;

const answerOf = (...categories: ExpenseCategoryReadModel[]) => ({
  categories,
});

type Answer = ReturnType<typeof answerOf>;

const summaryOf = (categories: readonly ExpenseCategoryReadModel[]) =>
  categories.map((category) => {
    const { id, name, status } = category as unknown as {
      id: string;
      name: string;
      status: Status;
    };
    return `${id}:${name}:${status}`;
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

const signals: AbortSignal[] = [];

function holdRead() {
  const read = deferred<Answer>();
  listCategories.mockImplementationOnce(
    (_input: unknown, options: { signal: AbortSignal }) => {
      signals.push(options.signal);
      return read.promise;
    }
  );
  return read;
}

const settle = () =>
  act(async () => {
    for (let turn = 0; turn < 10; turn += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: each turn lets the chained promises of the hook advance
      await Promise.resolve();
    }
  });

const tick = () =>
  act(() => {
    vi.advanceTimersByTime(250);
  });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

beforeEach(() => {
  signals.length = 0;
  listCategories.mockReset();
  listCategories.mockResolvedValue(answerOf());
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
});

describe("useExpenseCategories: a save while a read is in flight", () => {
  it("a created category stays when the old read answers after the save", async () => {
    const old = holdRead();
    const fresh = holdRead();
    const { result } = renderHook(() => useExpenseCategories("org-a"));
    expect(listCategories).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.upsert(categoryOf("cat-new", "Frete"));
    });
    expect(listCategories).toHaveBeenCalledTimes(2);
    expect(summaryOf(result.current.state.categories)).toEqual([
      "cat-new:Frete:active",
    ]);

    await act(async () => {
      old.resolve(answerOf(categoryOf("cat-1")));
      await old.promise;
    });
    await settle();
    expect(summaryOf(result.current.state.categories)).toEqual([
      "cat-new:Frete:active",
    ]);
    expect(result.current.state.isLoading).toBe(true);

    await act(async () => {
      fresh.resolve(
        answerOf(categoryOf("cat-1"), categoryOf("cat-new", "Frete"))
      );
      await fresh.promise;
    });
    await settle();
    expect(summaryOf(result.current.state.categories)).toEqual([
      "cat-1:cat-1:active",
      "cat-new:Frete:active",
    ]);
    expect(result.current.state.isLoading).toBe(false);
    expect(result.current.state.error).toBeNull();
  });

  it("a rename holds against an old read that still has the old name", async () => {
    listCategories.mockResolvedValueOnce(
      answerOf(categoryOf("cat-1", "Antigo"))
    );
    const { result } = renderHook(() => useExpenseCategories("org-a"));
    await settle();

    const old = holdRead();
    const fresh = holdRead();
    act(() => {
      result.current.reload();
    });
    act(() => {
      result.current.upsert(categoryOf("cat-1", "Novo"));
    });
    expect(listCategories).toHaveBeenCalledTimes(3);

    await act(async () => {
      old.resolve(answerOf(categoryOf("cat-1", "Antigo")));
      await old.promise;
    });
    await settle();
    expect(summaryOf(result.current.state.categories)).toEqual([
      "cat-1:Novo:active",
    ]);

    await act(async () => {
      fresh.resolve(answerOf(categoryOf("cat-1", "Novo")));
      await fresh.promise;
    });
    await settle();
    expect(summaryOf(result.current.state.categories)).toEqual([
      "cat-1:Novo:active",
    ]);
  });

  it("an archive holds against an old read that still has the category active", async () => {
    listCategories.mockResolvedValueOnce(answerOf(categoryOf("cat-1")));
    const { result } = renderHook(() => useExpenseCategories("org-a"));
    await settle();

    const old = holdRead();
    const fresh = holdRead();
    act(() => {
      result.current.reload();
    });
    act(() => {
      result.current.upsert(categoryOf("cat-1", "cat-1", "archived"));
    });

    await act(async () => {
      old.resolve(answerOf(categoryOf("cat-1")));
      await old.promise;
    });
    await settle();
    expect(summaryOf(result.current.state.categories)).toEqual([
      "cat-1:cat-1:archived",
    ]);

    await act(async () => {
      fresh.resolve(answerOf(categoryOf("cat-1", "cat-1", "archived")));
      await fresh.promise;
    });
    await settle();
    expect(summaryOf(result.current.state.categories)).toEqual([
      "cat-1:cat-1:archived",
    ]);
  });

  it("the overtaken read has its signal cancelled and shows no error, even when it fails", async () => {
    const old = holdRead();
    const fresh = holdRead();
    const { result } = renderHook(() => useExpenseCategories("org-a"));

    act(() => {
      result.current.upsert(categoryOf("cat-new"));
    });
    expect(signals).toHaveLength(2);
    expect(signals[0]?.aborted).toBe(false);
    tick();
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    await act(async () => {
      old.reject(new DOMException("read_left_behind", "AbortError"));
      await old.promise.catch(() => undefined);
    });
    await settle();
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.isLoading).toBe(true);
    expect(summaryOf(result.current.state.categories)).toEqual([
      "cat-new:cat-new:active",
    ]);

    await act(async () => {
      fresh.resolve(answerOf(categoryOf("cat-new")));
      await fresh.promise;
    });
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.isLoading).toBe(false);
  });

  it("when the new read fails the saved category stays, with the load error", async () => {
    const old = holdRead();
    const failure = new Error("boom");
    listCategories.mockRejectedValueOnce(failure);
    const { result } = renderHook(() => useExpenseCategories("org-a"));

    act(() => {
      result.current.upsert(categoryOf("cat-new", "Frete"));
    });
    await settle();
    expect(result.current.state.error).toBe(
      expenseErrorMessage(failure, "load")
    );
    expect(result.current.state.isLoading).toBe(false);
    expect(summaryOf(result.current.state.categories)).toEqual([
      "cat-new:Frete:active",
    ]);

    await act(async () => {
      old.resolve(answerOf(categoryOf("cat-1")));
      await old.promise;
    });
    await settle();
    expect(summaryOf(result.current.state.categories)).toEqual([
      "cat-new:Frete:active",
    ]);
  });
});

describe("useExpenseCategories: a save after leaving the screen", () => {
  it("does not start a read when the read in flight was dropped by leaving", () => {
    holdRead();
    const { result, unmount } = renderHook(() => useExpenseCategories("org-a"));
    const { upsert } = result.current;
    unmount();

    act(() => {
      upsert(categoryOf("cat-new"));
    });
    expect(listCategories).toHaveBeenCalledTimes(1);
  });
});

describe("useExpenseCategories: a save with no read in flight", () => {
  it("makes no further call, after a read that answered and after one that failed", async () => {
    listCategories.mockResolvedValueOnce(answerOf(categoryOf("cat-1")));
    const { result } = renderHook(() => useExpenseCategories("org-a"));
    await settle();
    expect(listCategories).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.upsert(categoryOf("cat-new"));
    });
    await settle();
    expect(listCategories).toHaveBeenCalledTimes(1);
    expect(summaryOf(result.current.state.categories)).toEqual([
      "cat-1:cat-1:active",
      "cat-new:cat-new:active",
    ]);

    listCategories.mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      await result.current.reload();
    });
    expect(listCategories).toHaveBeenCalledTimes(2);
    act(() => {
      result.current.upsert(categoryOf("cat-other"));
    });
    await settle();
    expect(listCategories).toHaveBeenCalledTimes(2);
  });
});
