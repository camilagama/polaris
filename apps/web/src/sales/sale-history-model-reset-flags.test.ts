import { describe, expect, it } from "vitest";
import {
  historyLoaded,
  historyLoadFailed,
  initialHistoryState,
  loadMoreStarted,
} from "./sale-history-model";

const KEY = "period=today";

function loadingMoreState() {
  const ready = historyLoaded(
    initialHistoryState(),
    { hasMore: true, sales: [] },
    KEY
  );
  const state = loadMoreStarted(ready, KEY);
  expect(state.loadingMore).toBe(true);
  expect(state.hasMore).toBe(true);
  return state;
}

describe("the sales list state at the start and after a failed first page", () => {
  it("starts with nothing loaded, nothing more to load and nothing loading more", () => {
    expect(initialHistoryState()).toEqual({
      hasMore: false,
      list: "loading",
      listError: null,
      listKey: null,
      loadingMore: false,
      moreError: null,
      refresh: "idle",
      sales: [],
    });
  });

  it("stops loading more when the first page of the same filter fails under it", () => {
    const state = historyLoadFailed(loadingMoreState(), new Error("x"), KEY);
    expect(state.refresh).toBe("failed");
    expect(state.loadingMore).toBe(false);
  });

  it("offers nothing more when the first page of another filter fails", () => {
    const state = historyLoadFailed(
      loadingMoreState(),
      new Error("x"),
      "period=week"
    );
    expect(state.list).toBe("error");
    expect(state.hasMore).toBe(false);
    expect(state.loadingMore).toBe(false);
  });
});
