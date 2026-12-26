import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  productStockHref,
  stockProductHref,
  stockProductLinks,
} from "../catalog/products-link-model";
import {
  canLoadMoreStock,
  defaultStockFilters,
  framedListState,
  initialStockListState,
  readStockLinkFilters,
  readStockLinkSearch,
  STOCK_PAGE_SIZE,
  stockAttentionLinks,
  stockAttentionRequest,
  stockBalanceUpdated,
  stockCountText,
  stockCoverIds,
  stockEmptyMessage,
  stockListRequest,
  stockListView,
  stockLoaded,
  stockLoadFailed,
  stockLoading,
  stockMoreFailed,
  stockMoreLoaded,
  stockMoreStarted,
  stockMoreView,
  stockRowActions,
  stockRows,
  type VariantCount,
  variantCount,
} from "./stock-list-model";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";

function variantId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function entry(
  n: number,
  overrides: Partial<InventoryBalanceEntryReadModel> = {}
): InventoryBalanceEntryReadModel {
  return {
    isDefaultVariant: false,
    listPrice: null,
    movingAverageCost: "12.340000",
    productId: "11111111-1111-4111-8111-111111111111",
    productName: "Camiseta Polaris",
    productStatus: "active",
    quantity: 3,
    sku: "CAM-AZ-M",
    updatedAt: "2026-10-09T12:00:00.000Z",
    values: [
      { optionName: "color", optionValueName: "Azul" },
      { optionName: "size", optionValueName: "M" },
    ],
    variantId: variantId(n),
    version: 2,
    ...overrides,
  };
}

const KEY = "filtro-a";
const OTHER_KEY = "filtro-b";

const ready = (
  entries: InventoryBalanceEntryReadModel[],
  nextCursor: string | null = null
) => stockLoaded(initialStockListState(), { entries, nextCursor }, KEY, null);

describe("stockListRequest", () => {
  it("asks only for what is needed in one read", () => {
    expect(stockListRequest(organizationId, defaultStockFilters, null)).toEqual(
      {
        limit: STOCK_PAGE_SIZE,
        organizationId,
        productStatus: "active",
        stock: "all",
      }
    );
  });

  it("sends the trimmed search, the stock filter, archived scope and cursor", () => {
    expect(
      stockListRequest(
        organizationId,
        {
          includeArchived: true,
          query: "  azul ",
          stock: "with_stock",
          unknownCost: false,
        },
        "next-cursor"
      )
    ).toEqual({
      cursor: "next-cursor",
      limit: STOCK_PAGE_SIZE,
      organizationId,
      productStatus: "all",
      query: "azul",
      stock: "with_stock",
    });
  });

  it("asks the server for the variants without a known cost, with no stock filter", () => {
    expect(
      stockListRequest(
        organizationId,
        { ...defaultStockFilters, unknownCost: true },
        null
      )
    ).toEqual({
      cost: "unknown",
      limit: STOCK_PAGE_SIZE,
      organizationId,
      productStatus: "active",
      stock: "all",
    });
  });

  it("combines the unknown cost with the stock filter in one read", () => {
    expect(
      stockListRequest(
        organizationId,
        { ...defaultStockFilters, stock: "without_stock", unknownCost: true },
        null
      )
    ).toMatchObject({ cost: "unknown", stock: "without_stock" });
  });

  it("never sends a cost option unless the unknown cost is asked for", () => {
    for (const stock of ["all", "with_stock", "without_stock"] as const) {
      expect(
        stockListRequest(
          organizationId,
          { ...defaultStockFilters, stock },
          null
        )
      ).not.toHaveProperty("cost");
    }
  });

  it("leaves out a blank search", () => {
    expect(
      stockListRequest(
        organizationId,
        { ...defaultStockFilters, query: "   " },
        null
      )
    ).not.toHaveProperty("query");
  });
});

describe("the link between the stock and the product", () => {
  it("leads the name of a variant row to the product on that variant, and a default variant to the product", () => {
    const [variant] = stockRows([entry(1)]);
    const [single] = stockRows([
      entry(2, { isDefaultVariant: true, values: [] }),
    ]);
    expect(variant?.productHref).toBe(
      `/products?produto=11111111-1111-4111-8111-111111111111&variante=${variantId(1)}`
    );
    expect(single?.productHref).toBe(
      "/products?produto=11111111-1111-4111-8111-111111111111"
    );
  });

  it("opens the stock on the name of the product, with the archived ones in only when the product is archived", () => {
    expect(stockProductHref("Camiseta & Cia", false)).toBe(
      "/inventory?busca=Camiseta+%26+Cia"
    );
    expect(stockProductHref("Camiseta", true)).toBe(
      "/inventory?busca=Camiseta&arquivados=1"
    );
  });

  it("offers each link only to a role that can read what it leads to, and fails closed for an unknown one", () => {
    expect(stockProductLinks("owner")).toEqual({
      toProduct: true,
      toStock: true,
    });
    for (const role of ["", "visitante", "OWNER"]) {
      expect(stockProductLinks(role)).toEqual({
        toProduct: false,
        toStock: false,
      });
    }
  });

  it('gives "Ver estoque" to a product that exists and to a role that can read the stock, with the archived switch for an archived one', () => {
    const active = { name: "Camiseta", status: "active" };
    expect(productStockHref(active, "owner")).toBe("/inventory?busca=Camiseta");
    expect(productStockHref({ ...active, status: "archived" }, "owner")).toBe(
      "/inventory?busca=Camiseta&arquivados=1"
    );
    expect(productStockHref(active, "visitante")).toBeNull();
    expect(productStockHref(null, "owner")).toBeNull();
  });

  it("reads the search back as typed, cut to what the server takes, and nothing else", () => {
    expect(
      readStockLinkSearch(stockProductHref("Camiseta & Cia", true).slice(10))
    ).toEqual({ includeArchived: true, query: "Camiseta & Cia" });
    expect(readStockLinkSearch(`?busca=${"a".repeat(150)}`).query).toHaveLength(
      100
    );
    for (const search of ["", "?", "?arquivados=sim", "?busca="]) {
      expect(readStockLinkSearch(search)).toEqual({
        includeArchived: false,
        query: "",
      });
    }
  });
});

describe("readStockLinkFilters", () => {
  it("reads the two addresses the Início links to", () => {
    expect(readStockLinkFilters("?filtro=sem-saldo")).toEqual({
      stock: "without_stock",
      unknownCost: false,
    });
    for (const search of ["?filtro=sem-custo", "?x=1&filtro=sem-custo"]) {
      expect(readStockLinkFilters(search)).toEqual({
        stock: "all",
        unknownCost: true,
      });
    }
  });

  it("opens the plain list for anything else", () => {
    for (const search of [
      "",
      "?",
      "?filtro=",
      "?filtro=todas",
      "?filtro=SEM-CUSTO",
      "?filtro=unknown_cost",
      "?filtro=sem-custo%00",
      "?filtro=<script>alert(1)</script>",
    ]) {
      expect(readStockLinkFilters(search)).toEqual({
        stock: "all",
        unknownCost: false,
      });
    }
  });

  it("takes the first of two values", () => {
    expect(
      readStockLinkFilters("?filtro=sem-saldo&filtro=sem-custo").stock
    ).toBe("without_stock");
  });
});

describe("list state", () => {
  it("starts loading and shows the first page", () => {
    const state = ready([entry(1), entry(2)], null);
    expect(state.status).toBe("ready");
    expect(state.entries).toHaveLength(2);
  });

  it("a failed read for the same filter keeps the list, hides the button and flags it as possibly old", () => {
    const state = stockLoadFailed(
      stockLoading(ready([entry(1)], "c")),
      new TypeError("offline"),
      KEY
    );
    expect(state.status).toBe("ready");
    expect(state.entries).toHaveLength(1);
    expect(stockMoreView(state, KEY)).toMatchObject({
      error: null,
      refreshFailed: true,
      refreshing: false,
      visible: false,
    });
    expect(canLoadMoreStock(state, KEY)).toBe(false);
  });

  it("a failed read for another filter drops the old rows and shows the list error", () => {
    const state = stockLoadFailed(
      stockLoading(ready([entry(1)], "c")),
      new TypeError("offline"),
      OTHER_KEY
    );
    expect(state.status).toBe("error");
    expect(state.entries).toEqual([]);
    expect(state.nextCursor).toBeNull();
    expect(stockMoreView(state, OTHER_KEY).visible).toBe(false);
  });

  it("hides the button while the first page is read again and when the filter in force is another one", () => {
    const state = stockLoading(ready([entry(1)], "c"));
    expect(stockMoreView(state, KEY)).toMatchObject({
      refreshing: true,
      visible: false,
    });
    const idle = ready([entry(1)], "c");
    expect(canLoadMoreStock(idle, OTHER_KEY)).toBe(false);
    expect(stockMoreView(idle, OTHER_KEY).visible).toBe(false);
    expect(stockMoreStarted(idle, OTHER_KEY)).toBe(idle);
  });

  it("a first page for another filter replaces rows, key and cursor together", () => {
    const state = stockLoaded(
      stockLoading(ready([entry(1), entry(2)], "cursor-1")),
      { entries: [entry(9)], nextCursor: "cursor-9" },
      OTHER_KEY,
      null
    );
    expect(state.entries.map((item) => item.variantId)).toEqual([variantId(9)]);
    expect(state.nextCursor).toBe("cursor-9");
    expect(canLoadMoreStock(state, KEY)).toBe(false);
    expect(canLoadMoreStock(state, OTHER_KEY)).toBe(true);
  });

  it("rereading the first page drops the next page in flight and keeps the list", () => {
    const inFlight = stockMoreStarted(
      ready([entry(1), entry(2)], "cursor-1"),
      KEY
    );
    expect(inFlight.loadingMore).toBe(true);

    const state = stockLoading(inFlight);
    expect(state.loadingMore).toBe(false);
    expect(state.status).toBe("ready");
    expect(state.entries).toEqual(inFlight.entries);
    expect(state.nextCursor).toBe("cursor-1");
    expect(canLoadMoreStock(state, KEY)).toBe(false);
  });

  it("turns a failed first load into an error that says only what failed (the notice says the rest)", () => {
    const state = stockLoadFailed(
      initialStockListState(),
      { code: "UNAUTHORIZED" },
      KEY
    );
    expect(state.status).toBe("error");
    expect(state.error).toBe("Não foi possível carregar o estoque.");
  });

  it("pages with a cursor and never repeats a variant", () => {
    const first = ready([entry(1), entry(2)], "cursor-1");
    expect(canLoadMoreStock(first, KEY)).toBe(true);
    const started = stockMoreStarted(first, KEY);
    expect(started.loadingMore).toBe(true);
    expect(canLoadMoreStock(started, KEY)).toBe(false);
    expect(stockMoreStarted(started, KEY)).toBe(started);

    const next = stockMoreLoaded(started, {
      entries: [entry(2), entry(3)],
      nextCursor: null,
    });
    expect(next.entries.map((item) => item.variantId)).toEqual([
      variantId(1),
      variantId(2),
      variantId(3),
    ]);
    expect(next.loadingMore).toBe(false);
    expect(canLoadMoreStock(next, KEY)).toBe(false);
  });

  it("reports a failed page without losing the list", () => {
    const state = stockMoreFailed(
      stockMoreStarted(ready([entry(1)], "c"), KEY),
      { code: "FORBIDDEN" }
    );
    expect(state.entries).toHaveLength(1);
    expect(state.loadingMore).toBe(false);
    expect(state.moreError).toContain("acesso");
  });

  it("keeps the last update time when a replayed command has no new one", () => {
    const state = stockBalanceUpdated(
      ready([entry(1)]),
      {
        movingAverageCost: null,
        quantity: 0,
        variantId: variantId(1),
        version: 6,
      },
      null
    );
    expect(state.entries[0]).toMatchObject({
      quantity: 0,
      updatedAt: "2026-10-09T12:00:00.000Z",
      version: 6,
    });
  });

  it("applies a returned balance to its row only", () => {
    const state = stockBalanceUpdated(
      ready([entry(1), entry(2)]),
      {
        movingAverageCost: "15.000000",
        quantity: 9,
        variantId: variantId(2),
        version: 5,
      },
      "2026-10-10T08:00:00.000Z"
    );
    expect(state.entries[0]?.quantity).toBe(3);
    expect(state.entries[1]).toMatchObject({
      movingAverageCost: "15.000000",
      quantity: 9,
      updatedAt: "2026-10-10T08:00:00.000Z",
      version: 5,
    });
  });
});

describe("stockRows", () => {
  it("shows product, variant, SKU, quantity and average cost, and no date: the movement panel has it", () => {
    const [row] = stockRows([entry(1, { quantity: 1234 })]);
    expect(row).toMatchObject({
      archived: false,
      costText: "R$ 12,34",
      costUnknown: false,
      productName: "Camiseta Polaris",
      quantityText: "1.234",
      skuText: "CAM-AZ-M",
      tone: "ok",
      variantText: "Azul / M",
    });
    expect(row).not.toHaveProperty("updatedText");
  });

  it("never turns an unknown cost into zero", () => {
    const [row] = stockRows([entry(1, { movingAverageCost: null })]);
    expect(row?.costText).toBe("Custo desconhecido");
    expect(row?.costUnknown).toBe(true);
  });

  it("marks a variant without balance", () => {
    const [row] = stockRows([
      entry(1, { movingAverageCost: null, quantity: 0, updatedAt: null }),
    ]);
    expect(row).toMatchObject({ tone: "empty" });
  });

  it("labels the default variant and archived products", () => {
    const [row] = stockRows([
      entry(1, {
        isDefaultVariant: true,
        listPrice: null,
        productStatus: "archived",
        sku: null,
        values: [],
      }),
    ]);
    expect(row).toMatchObject({
      archived: true,
      skuText: null,
      variantText: "Variante padrão",
    });
  });

  it("carries the target a command acts on, including the version", () => {
    const [row] = stockRows([entry(7, { version: 4 })]);
    expect(row?.target).toEqual({
      archived: false,
      movingAverageCost: "12.340000",
      productName: "Camiseta Polaris",
      quantity: 3,
      updatedAt: "2026-10-09T12:00:00.000Z",
      variantId: variantId(7),
      variantText: "Azul / M",
      version: 4,
    });
  });
});

describe("views", () => {
  it("covers loading, error, empty and ready", () => {
    expect(stockListView(initialStockListState(), defaultStockFilters)).toEqual(
      { kind: "loading" }
    );
    expect(
      stockListView(
        stockLoadFailed(initialStockListState(), new Error("x"), KEY),
        defaultStockFilters
      ).kind
    ).toBe("error");
    expect(stockListView(ready([]), defaultStockFilters)).toMatchObject({
      kind: "empty",
      showCatalogLink: true,
    });
    expect(stockListView(ready([entry(1)]), defaultStockFilters).kind).toBe(
      "ready"
    );
  });

  it("frames the list in every state but the error and the empty catalog", () => {
    const frameOf = (state: Parameters<typeof stockListView>[0], query = "") =>
      framedListState(stockListView(state, { ...defaultStockFilters, query }));
    expect(frameOf(initialStockListState())).toBe("loading");
    expect(frameOf(ready([entry(1)]))).toBe("rows");
    expect(frameOf(ready([]), "zzz")).toBe("filtered-empty");
    expect(frameOf(ready([]))).toBeNull();
    expect(
      frameOf(stockLoadFailed(initialStockListState(), new Error("x"), KEY))
    ).toBeNull();
  });

  it("explains an empty result by the filter that caused it", () => {
    expect(stockEmptyMessage({ ...defaultStockFilters, query: " azul " })).toBe(
      "Nenhuma variante com “azul”."
    );
    expect(
      stockEmptyMessage({ ...defaultStockFilters, stock: "with_stock" })
    ).toBe(
      "Nenhuma variante com saldo. Tire o filtro para ver as variantes e dar entrada no estoque."
    );
    expect(
      stockEmptyMessage({ ...defaultStockFilters, stock: "without_stock" })
    ).toContain("têm saldo");
    expect(
      stockListView(ready([]), { ...defaultStockFilters, query: "x" })
    ).toMatchObject({ kind: "empty", showCatalogLink: false });
  });

  it("keeps the empty search on screen, not the empty catalog, while the cleared search waits to be read", () => {
    const searched = { ...defaultStockFilters, query: "zzz" };
    const state = stockLoaded(
      initialStockListState(),
      { entries: [], nextCursor: null },
      KEY,
      searched
    );
    const view = stockListView(state, defaultStockFilters);
    expect(view).toMatchObject({
      kind: "empty",
      message: "Nenhuma variante com “zzz”.",
      showCatalogLink: false,
    });
    expect(framedListState(view)).toBe("filtered-empty");
  });

  it("says why the list without a cost is empty, online and without connection", () => {
    const filters = { ...defaultStockFilters, unknownCost: true };
    expect(stockEmptyMessage(filters)).toBe("Todas as variantes têm custo.");
    const offlineMessage =
      "Sem conexão. A lista de variantes sem custo não carrega agora.";
    expect(stockEmptyMessage(filters, true)).toBe(offlineMessage);
    expect(stockEmptyMessage({ ...filters, query: "azul" }, true)).toBe(
      offlineMessage
    );
    expect(stockListView(ready([]), filters, true)).toMatchObject({
      kind: "empty",
      message: offlineMessage,
      showCatalogLink: false,
    });
  });

  it("does not count the variants without a cost when the device cannot know them", () => {
    const filters = { ...defaultStockFilters, unknownCost: true };
    expect(stockCountText(ready([]), filters, true)).toBeNull();
    // online it is the server's count; offline without the filter it is the device's list
    expect(stockCountText(ready([]), filters)).toBe("0 variantes");
    expect(stockCountText(ready([entry(1)]), defaultStockFilters, true)).toBe(
      "1 variante"
    );
  });

  it("says so when the unknown cost and the stock filter leave nothing", () => {
    expect(
      stockEmptyMessage({
        ...defaultStockFilters,
        stock: "without_stock",
        unknownCost: true,
      })
    ).toBe("Nenhuma variante sem custo com esse saldo.");
  });

  it("describes the load-more control and the count", () => {
    const withMore = ready([entry(1)], "c");
    expect(stockMoreView(withMore, KEY)).toMatchObject({
      busy: false,
      label: "Carregar mais",
      visible: true,
    });
    expect(stockMoreView(stockMoreStarted(withMore, KEY), KEY)).toMatchObject({
      busy: true,
      label: "Carregando…",
    });
    expect(stockMoreView(ready([entry(1)]), KEY).visible).toBe(false);
    expect(stockCountText(ready([entry(1)]))).toBe("1 variante");
    expect(
      stockCountText(ready([entry(1), entry(2), entry(3), entry(4)]))
    ).toBe("4 variantes");
    expect(stockCountText(withMore)).toBe("1 variante · há mais");
    expect(
      stockCountText(ready([entry(1), entry(2), entry(3), entry(4)], "c"))
    ).toBe("4 variantes · há mais");
  });

  it('counts an empty list without "há mais" and keeps the rows when a later page only repeats them', () => {
    expect(stockCountText(ready([]))).toBe("0 variantes");
    const started = stockMoreStarted(ready([entry(1)], "c"), KEY);
    const repeated = stockMoreLoaded(started, {
      entries: [entry(1)],
      nextCursor: "d",
    });
    expect(repeated.entries).toHaveLength(1);
    expect(stockCountText(repeated)).toBe("1 variante · há mais");
  });
});

const page = (count: number, more = false): VariantCount => ({ count, more });

describe("stockAttentionLinks", () => {
  it("says the noun once and links each number to its filter", () => {
    expect(
      stockAttentionLinks({ unknownCost: page(1), withoutStock: page(1) })
    ).toEqual([
      {
        href: "/inventory?filtro=sem-saldo",
        id: "without-stock",
        text: "1 variante sem saldo",
      },
      {
        href: "/inventory?filtro=sem-custo",
        id: "unknown-cost",
        text: "1 sem custo",
      },
    ]);
    expect(
      stockAttentionLinks({ unknownCost: page(3), withoutStock: page(2) }).map(
        (link) => link.text
      )
    ).toEqual(["2 variantes sem saldo", "3 sem custo"]);
  });

  it("leaves out what is zero, and gives the noun to the one that stays", () => {
    expect(
      stockAttentionLinks({ unknownCost: page(2), withoutStock: page(0) }).map(
        (link) => link.text
      )
    ).toEqual(["2 variantes sem custo"]);
    expect(
      stockAttentionLinks({ unknownCost: page(0), withoutStock: page(1) }).map(
        (link) => link.text
      )
    ).toEqual(["1 variante sem saldo"]);
  });

  it("is empty with nothing to do, so the strip does not show", () => {
    expect(
      stockAttentionLinks({ unknownCost: page(0), withoutStock: page(0) })
    ).toEqual([]);
  });

  it("says '100 ou mais' when the page was full", () => {
    expect(
      stockAttentionLinks({
        unknownCost: page(100, true),
        withoutStock: page(100, true),
      }).map((link) => link.text)
    ).toEqual(["100 ou mais variantes sem saldo", "100 ou mais sem custo"]);
  });

  it("opens the filters the link of the Início opens", () => {
    for (const link of stockAttentionLinks({
      unknownCost: page(1),
      withoutStock: page(1),
    })) {
      const filters = readStockLinkFilters(
        new URL(link.href, "http://x").search
      );
      expect(filters).toEqual(
        link.id === "without-stock"
          ? { stock: "without_stock", unknownCost: false }
          : { stock: "all", unknownCost: true }
      );
    }
  });
});

describe("stockAttentionRequest and variantCount", () => {
  it("reads a page of active products, by balance or by cost", () => {
    expect(stockAttentionRequest(organizationId, "without-stock")).toEqual({
      limit: 100,
      organizationId,
      productStatus: "active",
      stock: "without_stock",
    });
    expect(stockAttentionRequest(organizationId, "unknown-cost")).toEqual({
      cost: "unknown",
      limit: 100,
      organizationId,
      productStatus: "active",
    });
  });

  it("counts the entries and whether there is another page", () => {
    expect(
      variantCount({ entries: [entry(1), entry(2)], nextCursor: null })
    ).toEqual(page(2));
    expect(variantCount({ entries: [entry(1)], nextCursor: "c" })).toEqual(
      page(1, true)
    );
  });
});

describe("stockRowActions (the buttons of a row, AC-1 and AC-7)", () => {
  const actionsOf = (
    overrides: Partial<InventoryBalanceEntryReadModel>,
    costUnavailable = false
  ) => {
    const [row] = stockRows([entry(1, overrides)], costUnavailable);
    if (!row) {
      throw new Error("no row");
    }
    return stockRowActions(row.target);
  };
  const labels = (actions: ReturnType<typeof actionsOf>) =>
    actions.map((action) => action.label);

  it("offers to inform the cost where counting was, for units with no cost", () => {
    const actions = actionsOf({ movingAverageCost: null, quantity: 3 });
    expect(labels(actions)).toEqual(["Receber", "Informar custo", "Baixar"]);
    expect(actions[1]).toEqual({
      action: "cost",
      label: "Informar custo",
      name: "Informar custo de Camiseta Polaris, Azul / M",
    });
  });

  it("does not offer it once the cost is known", () => {
    expect(labels(actionsOf({ quantity: 3 }))).toEqual([
      "Receber",
      "Contar",
      "Baixar",
    ]);
  });

  it("offers to give entry, not to inform the cost, with no units and no cost", () => {
    const actions = actionsOf({ movingAverageCost: null, quantity: 0 });
    expect(labels(actions)).toEqual(["Dar entrada", "Contar", "Baixar"]);
    expect(actions[0]).toEqual({
      action: "receive",
      label: "Dar entrada",
      name: "Dar entrada no estoque de Camiseta Polaris, Azul / M",
    });
  });

  it("keeps the three commands without a connection: the device does not know the cost", () => {
    expect(
      labels(actionsOf({ movingAverageCost: null, quantity: 3 }, true))
    ).toEqual(["Receber", "Contar", "Baixar"]);
    expect(
      labels(actionsOf({ movingAverageCost: null, quantity: 0 }, true))
    ).toEqual(["Receber", "Contar", "Baixar"]);
  });
});

describe("capa na lista do Estoque", () => {
  const COVER = "0199c2d0-0000-7000-8000-000000000c01";
  const OTHER = "0199c2d0-0000-7000-8000-000000000c02";

  it("só pede withCover quando a chave está ligada", () => {
    expect(
      stockListRequest(organizationId, defaultStockFilters, null, true)
    ).toMatchObject({ withCover: true });
    expect(
      stockListRequest(organizationId, defaultStockFilters, "c", false)
    ).not.toHaveProperty("withCover");
  });

  it("a linha leva a capa do produto, nula ou ausente como veio", () => {
    const [withCover, none, absent] = stockRows([
      entry(1, { coverAssetId: COVER }),
      entry(2, { coverAssetId: null }),
      entry(3),
    ]);
    expect(withCover?.coverAssetId).toBe(COVER);
    expect(none?.coverAssetId).toBeNull();
    expect(absent).not.toHaveProperty("coverAssetId");
  });

  it("a ordem das capas tem cada id uma vez, pela primeira linha, sem as linhas sem capa", () => {
    expect(
      stockCoverIds([
        entry(1, { coverAssetId: COVER }),
        entry(2, { coverAssetId: null }),
        entry(3, { coverAssetId: OTHER }),
        entry(4, { coverAssetId: COVER }),
        entry(5),
      ])
    ).toEqual([COVER, OTHER]);
  });

  it("aplicar um saldo devolvido por comando mantém a capa da linha", () => {
    const state = stockBalanceUpdated(
      ready([entry(1, { coverAssetId: COVER })]),
      {
        movingAverageCost: null,
        quantity: 9,
        variantId: variantId(1),
        version: 3,
      },
      null
    );
    expect(state.entries[0]?.coverAssetId).toBe(COVER);
  });
});
