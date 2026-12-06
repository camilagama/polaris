import { describe, expect, it } from "vitest";
import {
  defaultStockFilters,
  initialStockListState,
  readStockLinkSearch,
  stockListView,
  stockLoaded,
  stockLoadFailed,
} from "./stock-list-model";

/**
 * Edges of the stock list a person reads: a search that comes with a link is read without the spaces around it, a list
 * nobody has asked more of is not loading more, a first page that fails for the filter on screen stops the load of
 * more, an empty list read for the cost filter says every variant has a cost when the cost is not asked to be
 * unavailable, and a search of spaces is no search when the empty list says whether to offer the catalog. The links
 * and states are written by hand.
 */
describe("the search a link from a product carries", () => {
  it("is read without the spaces around it", () => {
    expect(readStockLinkSearch("?busca=%20%20vela%20%20")).toEqual({
      includeArchived: false,
      query: "vela",
    });
  });
});

describe("a list nobody has asked more of", () => {
  it("is not loading more", () => {
    expect(initialStockListState().loadingMore).toBe(false);
  });
});

describe("an empty list read for a search of spaces", () => {
  it("offers the link to the catalog, as for no search at all", () => {
    const view = stockListView(
      { ...initialStockListState(), status: "ready" },
      { ...defaultStockFilters, query: "   " }
    );

    expect(view).toMatchObject({ kind: "empty", showCatalogLink: true });
  });
});

describe("a first page that fails for the filter on screen", () => {
  it("stops the load of more and keeps the rows, saying they may be out of date", () => {
    const shown = {
      ...stockLoaded(
        initialStockListState(),
        { entries: [], nextCursor: "c1" },
        "k1",
        null
      ),
      loadingMore: true,
    };

    const state = stockLoadFailed(shown, new Error("falhou"), "k1");

    expect(state).toMatchObject({
      loadingMore: false,
      refresh: "failed",
      status: "ready",
    });
  });
});

describe("an empty list read for the variants whose cost is not known", () => {
  it("says every variant has a cost when nobody said the cost is unavailable", () => {
    const view = stockListView(
      { ...initialStockListState(), status: "ready" },
      { ...defaultStockFilters, unknownCost: true }
    );

    expect(view).toMatchObject({
      kind: "empty",
      message: "Todas as variantes têm custo.",
    });
  });
});
