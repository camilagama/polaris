import { describe, expect, it } from "vitest";
import {
  canLoadMorePaged,
  initialPagedList,
  type PagedListState,
  type PagedRefresh,
  type PagedStatus,
  pagedLoaded,
  pagedLoadFailed,
  pagedLoading,
  pagedMoreFailed,
  pagedMoreLoaded,
  pagedMoreStarted,
} from "./paged-list";

interface Row {
  id: string;
}

type State = PagedListState<Row, string>;

const A: Row = { id: "a" };
const B: Row = { id: "b" };
const C: Row = { id: "c" };
const keyOf = (row: Row) => row.id;

function ready(overrides: Partial<State> = {}): State {
  return {
    ...initialPagedList<Row, string>(),
    listKey: "k1",
    next: "cursor-1",
    rows: [A, B],
    status: "ready",
    ...overrides,
  };
}

describe("paged list core", () => {
  it("starts empty and loading", () => {
    expect(initialPagedList<Row, string>()).toEqual({
      error: null,
      listKey: null,
      loadingMore: false,
      moreError: null,
      next: null,
      refresh: "idle",
      rows: [],
      status: "loading",
    });
  });

  it("keeps the rows and marks the refresh as loading when a list is showing", () => {
    const state = ready({ loadingMore: true, moreError: "x" });

    const next = pagedLoading(state);

    expect(next.rows).toEqual([A, B]);
    expect(next.status).toBe("ready");
    expect(next.refresh).toBe("loading");
    expect(next.loadingMore).toBe(false);
    expect(next.moreError).toBeNull();
  });

  it("goes to loading when there is no list showing", () => {
    const state: State = {
      ...initialPagedList<Row, string>(),
      error: "falhou",
      status: "error",
    };

    const next = pagedLoading(state);

    expect(next.status).toBe("loading");
    expect(next.error).toBeNull();
    expect(next.refresh).toBe("idle");
  });

  it("replaces rows and cursor with the first page and records the list key", () => {
    const state = ready({
      error: "velho",
      loadingMore: true,
      moreError: "x",
      refresh: "failed",
    });

    const next = pagedLoaded(state, { next: "cursor-2", rows: [C] }, "k2");

    expect(next).toEqual({
      error: null,
      listKey: "k2",
      loadingMore: false,
      moreError: null,
      next: "cursor-2",
      refresh: "idle",
      rows: [C],
      status: "ready",
    });
  });

  it("keeps the rows and flags the refresh when the same list fails to reload", () => {
    const state = ready({ loadingMore: true, moreError: "x" });

    const next = pagedLoadFailed(state, "sem rede", "k1");

    expect(next.rows).toEqual([A, B]);
    expect(next.next).toBe("cursor-1");
    expect(next.status).toBe("ready");
    expect(next.refresh).toBe("failed");
    expect(next.loadingMore).toBe(false);
    expect(next.moreError).toBeNull();
    expect(next.error).toBeNull();
  });

  it("drops the rows when another list fails to load", () => {
    const state = ready({ refresh: "loading" });

    const next = pagedLoadFailed(state, "sem rede", "k2");

    expect(next).toEqual({
      error: "sem rede",
      listKey: null,
      loadingMore: false,
      moreError: null,
      next: null,
      refresh: "idle",
      rows: [],
      status: "error",
    });
  });

  it("allows loading more only for a settled list of the same key with a next page", () => {
    expect(canLoadMorePaged(ready(), "k1")).toBe(true);
    expect(canLoadMorePaged(ready(), "k2")).toBe(false);
    const busyRefreshes: PagedRefresh[] = ["loading", "failed"];
    for (const refresh of busyRefreshes) {
      expect(canLoadMorePaged(ready({ refresh }), "k1")).toBe(false);
    }
    const notReady: PagedStatus[] = ["loading", "error"];
    for (const status of notReady) {
      expect(canLoadMorePaged(ready({ status }), "k1")).toBe(false);
    }
    expect(canLoadMorePaged(ready({ next: null }), "k1")).toBe(false);
    expect(canLoadMorePaged(ready({ loadingMore: true }), "k1")).toBe(false);
  });

  it("starts loading more only when it can", () => {
    const blocked = ready({ next: null });
    expect(pagedMoreStarted(blocked, "k1")).toBe(blocked);

    const started = pagedMoreStarted(ready({ moreError: "x" }), "k1");
    expect(started.loadingMore).toBe(true);
    expect(started.moreError).toBeNull();
  });

  it("appends a page without repeating keys and takes its next cursor", () => {
    const state = ready({ loadingMore: true, moreError: "x" });

    const next = pagedMoreLoaded(state, { next: null, rows: [B, C] }, keyOf);

    expect(next.rows).toEqual([A, B, C]);
    expect(next.next).toBeNull();
    expect(next.loadingMore).toBe(false);
    expect(next.moreError).toBeNull();
  });

  it("keeps the message and the rows when loading more fails", () => {
    const state = ready({ loadingMore: true });

    const next = pagedMoreFailed(state, "sem rede");

    expect(next.moreError).toBe("sem rede");
    expect(next.loadingMore).toBe(false);
    expect(next.rows).toEqual([A, B]);
    expect(next.next).toBe("cursor-1");
  });
});
