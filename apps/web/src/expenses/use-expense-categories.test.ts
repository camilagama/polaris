// @vitest-environment happy-dom
import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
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

const categoryOf = (id: string, name = id) =>
  ({ id, name }) as unknown as ExpenseCategoryReadModel;

const answer = (...ids: string[]) => ({
  categories: ids.map((id) => categoryOf(id)),
});

const idsOf = (categories: readonly ExpenseCategoryReadModel[]) =>
  categories.map(({ id }) => id);

const namesOf = (categories: readonly ExpenseCategoryReadModel[]) =>
  categories.map((category) => (category as unknown as { name: string }).name);

type Answer = ReturnType<typeof answer>;

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

const settle = () =>
  act(async () => {
    await new Promise((done) => {
      setTimeout(done, 0);
    });
  });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

beforeEach(() => {
  listCategories.mockReset();
  listCategories.mockResolvedValue(answer("cat-1"));
});

describe("useExpenseCategories", () => {
  it("first read: loading, then the list and no error; asks for every status of the store", async () => {
    const inFlight = deferred<Answer>();
    listCategories.mockReturnValueOnce(inFlight.promise);
    const { result } = renderHook(() => useExpenseCategories("org-a"));
    await waitFor(() => expect(listCategories).toHaveBeenCalledTimes(1));
    expect(result.current.state).toEqual({
      categories: [],
      error: null,
      isLoading: true,
    });

    await act(async () => {
      inFlight.resolve(answer("cat-1", "cat-2"));
      await inFlight.promise;
    });
    expect(result.current.state.isLoading).toBe(false);
    expect(result.current.state.error).toBeNull();
    expect(idsOf(result.current.state.categories)).toEqual(["cat-1", "cat-2"]);
    expect(listCategories.mock.calls[0]?.[0]).toEqual({
      organizationId: "org-a",
      status: "all",
    });
  });

  it("an old answer that arrives after a reload does not replace the newer list", async () => {
    const old = deferred<Answer>();
    listCategories.mockReturnValueOnce(old.promise);
    const { result } = renderHook(() => useExpenseCategories("org-a"));
    await waitFor(() => expect(listCategories).toHaveBeenCalledTimes(1));

    listCategories.mockResolvedValueOnce(answer("new-cat"));
    await act(async () => {
      await result.current.reload();
    });
    expect(idsOf(result.current.state.categories)).toEqual(["new-cat"]);

    await act(async () => {
      old.resolve(answer("old-cat"));
      await old.promise;
    });
    await settle();
    expect(idsOf(result.current.state.categories)).toEqual(["new-cat"]);
    expect(result.current.state.isLoading).toBe(false);
    expect(result.current.state.error).toBeNull();
  });

  it("a failed reload keeps the list, shows the load message and stops loading; the next reload clears the error before it answers", async () => {
    const failure = new Error("boom");
    const { result } = renderHook(() => useExpenseCategories("org-a"));
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));
    expect(idsOf(result.current.state.categories)).toEqual(["cat-1"]);

    listCategories.mockRejectedValueOnce(failure);
    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.state.error).toBe(
      expenseErrorMessage(failure, "load")
    );
    expect(result.current.state.isLoading).toBe(false);
    expect(idsOf(result.current.state.categories)).toEqual(["cat-1"]);

    const next = deferred<Answer>();
    listCategories.mockReturnValueOnce(next.promise);
    let reloading: Promise<void> = Promise.resolve();
    act(() => {
      reloading = result.current.reload();
    });
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.isLoading).toBe(true);
    expect(idsOf(result.current.state.categories)).toEqual(["cat-1"]);

    await act(async () => {
      next.resolve(answer("cat-1", "cat-2"));
      await reloading;
    });
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.isLoading).toBe(false);
    expect(idsOf(result.current.state.categories)).toEqual(["cat-1", "cat-2"]);
  });

  it("the failure of a read that is no longer the current one does not set the error", async () => {
    const old = deferred<Answer>();
    listCategories.mockReturnValueOnce(old.promise);
    const { result } = renderHook(() => useExpenseCategories("org-a"));
    await waitFor(() => expect(listCategories).toHaveBeenCalledTimes(1));

    listCategories.mockResolvedValueOnce(answer("new-cat"));
    await act(async () => {
      await result.current.reload();
    });

    await act(async () => {
      old.reject(new Error("late failure"));
      await old.promise.catch(() => undefined);
    });
    await settle();
    expect(result.current.state).toEqual({
      categories: [categoryOf("new-cat")],
      error: null,
      isLoading: false,
    });
  });

  it("upsert replaces the category with the same id in place and appends a new one at the end", async () => {
    listCategories.mockResolvedValue(answer("cat-1", "cat-2", "cat-3"));
    const { result } = renderHook(() => useExpenseCategories("org-a"));
    await waitFor(() => expect(result.current.state.isLoading).toBe(false));

    act(() => {
      result.current.upsert(categoryOf("cat-2", "renamed"));
    });
    expect(idsOf(result.current.state.categories)).toEqual([
      "cat-1",
      "cat-2",
      "cat-3",
    ]);
    expect(namesOf(result.current.state.categories)).toEqual([
      "cat-1",
      "renamed",
      "cat-3",
    ]);

    act(() => {
      result.current.upsert(categoryOf("cat-4"));
    });
    expect(idsOf(result.current.state.categories)).toEqual([
      "cat-1",
      "cat-2",
      "cat-3",
      "cat-4",
    ]);
    expect(namesOf(result.current.state.categories)).toEqual([
      "cat-1",
      "renamed",
      "cat-3",
      "cat-4",
    ]);
    expect(result.current.state.error).toBeNull();
    expect(result.current.state.isLoading).toBe(false);
  });

  it("leaving the screen with a read open invalidates it: the read is cancelled and nothing is written when it ends", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {
      // a late state write would surface as a React warning
    });
    const inFlight = deferred<Answer>();
    let signal: AbortSignal | undefined;
    listCategories.mockImplementationOnce(
      (_input: unknown, options: { signal: AbortSignal }) => {
        ({ signal } = options);
        return inFlight.promise;
      }
    );
    let renders = 0;
    const { result, unmount } = renderHook(() => {
      renders += 1;
      return useExpenseCategories("org-a");
    });
    expect(listCategories).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(signal?.aborted).toBe(false);
    const stateBefore = result.current.state;

    unmount();
    const rendersAtLeave = renders;
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(signal?.aborted).toBe(true);

    await act(async () => {
      inFlight.resolve(answer("late-cat"));
      await inFlight.promise;
    });
    expect(renders).toBe(rendersAtLeave);
    expect(result.current.state).toBe(stateBefore);
    expect(consoleError).not.toHaveBeenCalled();
  });
});
