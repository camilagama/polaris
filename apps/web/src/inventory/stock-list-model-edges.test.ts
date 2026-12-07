import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  canLoadMoreStock,
  defaultStockFilters,
  initialStockListState,
  readStockLinkSearch,
  stockListView,
  stockLoaded,
  stockLoadFailed,
} from "./stock-list-model";

const KEY = "k1";

function entry(n: number): InventoryBalanceEntryReadModel {
  return {
    isDefaultVariant: false,
    listPrice: null,
    movingAverageCost: "12.340000",
    productId: "11111111-1111-4111-8111-111111111111",
    productName: "Camiseta Polaris",
    productStatus: "active",
    quantity: 3,
    sku: `CAM-${n}`,
    updatedAt: "2026-10-09T12:00:00.000Z",
    values: [],
    variantId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    version: 1,
  };
}

describe("the search a link from a product carries", () => {
  it("is read without the spaces around it", () => {
    expect(readStockLinkSearch("?busca=%20%20vela%20%20")).toEqual({
      includeArchived: false,
      query: "vela",
    });
  });
});

describe("a list nobody has asked more of", () => {
  it("is not loading more after its first page, and offers the next one", () => {
    const state = stockLoaded(
      initialStockListState(),
      { entries: [entry(1)], nextCursor: "c1" },
      KEY,
      null
    );

    expect(state.loadingMore).toBe(false);
    expect(canLoadMoreStock(state, KEY)).toBe(true);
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
    const rows = [entry(1), entry(2)];
    const shown = {
      ...stockLoaded(
        initialStockListState(),
        { entries: rows, nextCursor: "c1" },
        KEY,
        null
      ),
      loadingMore: true,
    };

    const state = stockLoadFailed(shown, new Error("falhou"), KEY);

    expect(state).toMatchObject({
      loadingMore: false,
      refresh: "failed",
      status: "ready",
    });
    expect(state.entries).toEqual(rows);
  });
});
