import type {
  InventoryBalanceEntryReadModel,
  InventoryBalanceReadModel,
  PolarisRpcClient,
} from "@polaris/contracts";
import { productHref, STOCK_QUERY_MAX } from "../catalog/products-link-model";
import { quantityText } from "../lib/count-text";
import { formatQuantity } from "../lib/format";
import { isLowStock, type LowStockThreshold } from "../lib/low-stock";
import {
  canLoadMorePaged,
  initialPagedList,
  type PagedListState,
  pagedLoaded,
  pagedLoadFailed,
  pagedLoading,
  pagedMoreFailed,
  pagedMoreLoaded,
  pagedMoreStarted,
} from "../lib/paged-list";
import { plainReadErrorMessage, readErrorMessage } from "../lib/rpc-error";
import { NEW_PRODUCT_HREF } from "../sales/sale-form-model";
import { canInformCost, type StockAction } from "./stock-command-model";
import {
  costText,
  itemName,
  type StockTarget,
  stockTarget,
  variantLabelText,
} from "./stock-target";

export const STOCK_PAGE_SIZE = 50;

export type StockFilter = "all" | "low" | "with_stock" | "without_stock";

export const STOCK_FILTERS: ReadonlyArray<readonly [StockFilter, string]> = [
  ["all", "Todas"],
  ["with_stock", "Com saldo"],
  ["low", "Baixo"],
  ["without_stock", "Sem saldo"],
];

/** The balance choices the list offers: "Baixo" only exists while the warning is on. */
export function stockFilterChoices(
  lowStockThreshold: LowStockThreshold
): ReadonlyArray<readonly [StockFilter, string]> {
  return lowStockThreshold === null
    ? STOCK_FILTERS.filter(([value]) => value !== "low")
    : STOCK_FILTERS;
}

export interface StockFilters {
  includeArchived: boolean;
  query: string;
  stock: StockFilter;
  /** Only the variants whose average cost is not known (it combines with `stock`). */
  unknownCost: boolean;
}

export const defaultStockFilters: StockFilters = {
  includeArchived: false,
  query: "",
  stock: "all",
  unknownCost: false,
};

/**
 * `/inventory?filtro=…`: the lists the Início and the Resultado link to. Any other value, or none, is the screen without a filter, and
 * the value is never shown; `saldo-baixo` is a list only while the warning is on.
 */
export function readStockLinkFilters(
  search: string,
  lowStockThreshold: LowStockThreshold = null
): Pick<StockFilters, "stock" | "unknownCost"> {
  switch (new URLSearchParams(search).get("filtro")) {
    case "sem-saldo":
      return { stock: "without_stock", unknownCost: false };
    case "sem-custo":
      return { stock: "all", unknownCost: true };
    case "saldo-baixo":
      return lowStockThreshold === null
        ? { stock: "all", unknownCost: false }
        : { stock: "low", unknownCost: false };
    default:
      return { stock: "all", unknownCost: false };
  }
}

/** The search and the archived switch a link from a product carries; a search is never taken from anywhere else. */
export function readStockLinkSearch(
  search: string
): Pick<StockFilters, "includeArchived" | "query"> {
  const params = new URLSearchParams(search);
  return {
    includeArchived: params.get("arquivados") === "1",
    query: (params.get("busca") ?? "").trim().slice(0, STOCK_QUERY_MAX),
  };
}

/** The filters besides the search, as `lib/list-return.ts` keeps them for the step back to the list. */
export function stockReturnFilter({
  includeArchived,
  stock,
  unknownCost,
}: StockFilters): string {
  return new URLSearchParams({
    archived: String(includeArchived),
    stock,
    unknownCost: String(unknownCost),
  }).toString();
}

/** Every filter the person had, so none of the ones a link brought shows through. */
export function readStockReturn({
  filter,
  query,
}: {
  filter: string;
  query: string;
}): StockFilters {
  const kept = new URLSearchParams(filter);
  return {
    includeArchived: kept.get("archived") === "true",
    query,
    stock:
      STOCK_FILTERS.find(([value]) => value === kept.get("stock"))?.[0] ??
      "all",
    unknownCost: kept.get("unknownCost") === "true",
  };
}

type ListBalancesInput = Parameters<
  PolarisRpcClient["inventory"]["listBalances"]
>[0];

/** The search text both the server and this device's search use: trimmed, at most what the server accepts. */
export function stockSearchText(query: string): string {
  return query.trim().slice(0, STOCK_QUERY_MAX);
}

/** The single read behind the screen; an empty search is simply left out. */
export function stockListRequest(
  organizationId: string,
  filters: StockFilters,
  cursor: string | null,
  withCover = false
): ListBalancesInput {
  const query = stockSearchText(filters.query);
  return {
    limit: STOCK_PAGE_SIZE,
    organizationId,
    productStatus: filters.includeArchived ? "all" : "active",
    stock: filters.stock,
    ...(filters.unknownCost ? { cost: "unknown" as const } : {}),
    ...(cursor === null ? {} : { cursor }),
    ...(query === "" ? {} : { query }),
    ...(withCover ? { withCover: true as const } : {}),
  };
}

export function stockEntryRequest(
  organizationId: string,
  variantId: string
): ListBalancesInput {
  return {
    limit: 1,
    organizationId,
    productStatus: "all",
    stock: "all",
    variantIds: [variantId],
  };
}

/* -------------------------------------------------------------------------- */
/* List state                                                                 */
/* -------------------------------------------------------------------------- */

export interface StockPage {
  entries: readonly InventoryBalanceEntryReadModel[];
  nextCursor: string | null;
}

export interface StockListState {
  entries: InventoryBalanceEntryReadModel[];
  /** A failed first load; a showing list keeps `moreError` instead. */
  error: string | null;
  /** The rows on screen are the device's copy, which never has the cost (ADR 0031), even after the connection is back. */
  fromDevice: boolean;
  /** The filter the rows on screen were read for; `null` while no first page has arrived. */
  listKey: string | null;
  loadingMore: boolean;
  /** A failed "load more" while a list is already showing. */
  moreError: string | null;
  nextCursor: string | null;
  /** The filters the rows on screen were read for, while the inputs may already show others (the search waits to pause); `null` when the caller did not say. */
  readFilters: StockFilters | null;
  /** The first page being read again under a list that is already showing, or that read having failed for the same filter. */
  refresh: "failed" | "idle" | "loading";
  status: "error" | "loading" | "ready";
}

function toCore(
  state: StockListState
): PagedListState<InventoryBalanceEntryReadModel, string> {
  return {
    error: state.error,
    listKey: state.listKey,
    loadingMore: state.loadingMore,
    moreError: state.moreError,
    next: state.nextCursor,
    refresh: state.refresh,
    rows: state.entries,
    status: state.status,
  };
}

type StockCoreKey =
  | "entries"
  | "error"
  | "listKey"
  | "loadingMore"
  | "moreError"
  | "nextCursor"
  | "refresh"
  | "status";

function fromCore(
  state: Omit<StockListState, StockCoreKey> &
    Partial<Pick<StockListState, "entries">>,
  core: PagedListState<InventoryBalanceEntryReadModel, string>
): StockListState {
  return {
    ...state,
    entries: core.rows === state.entries ? state.entries : [...core.rows],
    error: core.error,
    listKey: core.listKey,
    loadingMore: core.loadingMore,
    moreError: core.moreError,
    nextCursor: core.next,
    refresh: core.refresh,
    status: core.status,
  };
}

export function initialStockListState(): StockListState {
  return fromCore({ fromDevice: false, readFilters: null }, initialPagedList());
}

/** Starts a (re)load of the first page; a showing list stays visible. */
export function stockLoading(state: StockListState): StockListState {
  return fromCore(state, pagedLoading(toCore(state)));
}

/** The first page replaces the rows, the filter they belong to and the cursor together. */
export function stockLoaded(
  state: StockListState,
  page: StockPage,
  listKey: string,
  readFilters: StockFilters | null,
  fromDevice = false
): StockListState {
  return {
    ...fromCore(
      state,
      pagedLoaded(
        toCore(state),
        { next: page.nextCursor, rows: page.entries },
        listKey
      )
    ),
    fromDevice,
    readFilters,
  };
}

/**
 * A first page that failed. For the same filter the rows stay (they are its
 * own) and say they may be out of date; for another filter they leave, since
 * the filters would show one search and the rows another. `source` is where the page was being read from.
 */
export function stockLoadFailed(
  state: StockListState,
  error: unknown,
  listKey: string,
  source: "device" | "server" = "server"
): StockListState {
  const message =
    source === "device"
      ? plainReadErrorMessage("o estoque do aparelho")
      : readErrorMessage(error, "o estoque");
  return fromCore(state, pagedLoadFailed(toCore(state), message, listKey));
}

/** The server may still be answering after the connection is back, or fail to: the device's rows stay without cost. */
export function stockCostUnavailable(
  state: StockListState,
  offline: boolean
): boolean {
  return offline || state.fromDevice;
}

/** Only the next page of the list on screen, and only when that list was read for the filter in force. */
export function canLoadMoreStock(
  state: StockListState,
  listKey: string
): boolean {
  return canLoadMorePaged(toCore(state), listKey);
}

export function stockMoreStarted(
  state: StockListState,
  listKey: string
): StockListState {
  const core = toCore(state);
  const started = pagedMoreStarted(core, listKey);
  return started === core ? state : fromCore(state, started);
}

/** Appends a page, skipping variants already shown. */
export function stockMoreLoaded(
  state: StockListState,
  page: StockPage
): StockListState {
  return fromCore(
    state,
    pagedMoreLoaded(
      toCore(state),
      { next: page.nextCursor, rows: page.entries },
      (entry) => entry.variantId
    )
  );
}

export function stockMoreFailed(
  state: StockListState,
  error: unknown
): StockListState {
  return fromCore(
    state,
    pagedMoreFailed(toCore(state), readErrorMessage(error, "mais itens"))
  );
}

/** The entry with the balance a command (or a fresh read) returned, when it is the variant's. */
export function entryWithBalance(
  entry: InventoryBalanceEntryReadModel,
  balance: InventoryBalanceReadModel,
  updatedAt: string | null
): InventoryBalanceEntryReadModel {
  return entry.variantId === balance.variantId
    ? {
        ...entry,
        movingAverageCost: balance.movingAverageCost,
        quantity: balance.quantity,
        updatedAt: updatedAt ?? entry.updatedAt,
        version: balance.version,
      }
    : entry;
}

/**
 * Applies the balance a command (or a fresh read) returned to the row it
 * belongs to. The balance comes from the same transaction that moved stock, so
 * the row is current without reading the whole list again.
 */
export function stockBalanceUpdated(
  state: StockListState,
  balance: InventoryBalanceReadModel,
  updatedAt: string | null
): StockListState {
  return {
    ...state,
    entries: state.entries.map((entry) =>
      entryWithBalance(entry, balance, updatedAt)
    ),
  };
}

/* -------------------------------------------------------------------------- */
/* Views                                                                      */
/* -------------------------------------------------------------------------- */

/** One button of a row: the command it opens, its text, and its accessible name. */
export interface StockRowAction {
  action: StockAction;
  label: string;
  name: string;
}

/**
 * Receive, count and write off, in that order. Units with an unknown cost offer "Informar custo" where counting
 * was; a variant with no units and no cost offers "Dar entrada" (receiving asks for the cost). Without a connection
 * the cost is not on the device, so the three stay as they are.
 */
export function stockRowActions(target: StockTarget): StockRowAction[] {
  const subject = itemName(target, ", ");
  const noUnitsNoCost =
    target.quantity === 0 &&
    target.movingAverageCost === null &&
    !target.costUnavailable;
  return [
    noUnitsNoCost
      ? {
          action: "receive",
          label: "Dar entrada",
          name: `Dar entrada no estoque de ${subject}`,
        }
      : {
          action: "receive",
          label: "Receber",
          name: `Receber estoque de ${subject}`,
        },
    canInformCost(target)
      ? {
          action: "cost",
          label: "Informar custo",
          name: `Informar custo de ${subject}`,
        }
      : {
          action: "count",
          label: "Contar",
          name: `Contar estoque de ${subject}`,
        },
    {
      action: "write_off",
      label: "Baixar",
      name: `Baixar estoque de ${subject}`,
    },
  ];
}

export interface StockRow {
  archived: boolean;
  costText: string;
  /** The cost is not known: margins on this variant are indeterminate. */
  costUnknown: boolean;
  /** The product's capa; absent when the answer did not carry it (a list asked without `withCover`). */
  coverAssetId?: string | null;
  id: string;
  /** Where the name of the row leads: the product, on the variant when the row is one of a variant. */
  productHref: string;
  productName: string;
  quantity: number;
  quantityText: string;
  skuText: string | null;
  target: StockTarget;
  tone: "baixo" | "empty" | "ok";
  variantText: string | null;
}

function rowTone(
  quantity: number,
  lowStockThreshold: LowStockThreshold
): StockRow["tone"] {
  if (quantity === 0) {
    return "empty";
  }
  return isLowStock(quantity, lowStockThreshold) ? "baixo" : "ok";
}

export function stockRows(
  entries: readonly InventoryBalanceEntryReadModel[],
  costUnavailable = false,
  lowStockThreshold: LowStockThreshold = null
): StockRow[] {
  return entries.map((entry) => ({
    archived: entry.productStatus === "archived",
    costText: costUnavailable
      ? "Só com conexão"
      : costText(entry.movingAverageCost),
    costUnknown: !costUnavailable && entry.movingAverageCost === null,
    ...(entry.coverAssetId === undefined
      ? {}
      : { coverAssetId: entry.coverAssetId }),
    id: entry.variantId,
    productHref: productHref(
      entry.productId,
      entry.isDefaultVariant ? undefined : entry.variantId
    ),
    productName: entry.productName,
    quantity: entry.quantity,
    quantityText: formatQuantity(entry.quantity),
    skuText: entry.sku,
    target: stockTarget(entry, { costUnavailable }),
    tone: rowTone(entry.quantity, lowStockThreshold),
    variantText: variantLabelText(entry),
  }));
}

/**
 * The capa ids of the rows in the order they show, each once: the variants of one product share the capa, and the
 * loader reads the order to complete a batch with the rows after the one on screen.
 */
export function stockCoverIds(
  entries: readonly Pick<InventoryBalanceEntryReadModel, "coverAssetId">[]
): string[] {
  const ids = new Set<string>();
  for (const entry of entries) {
    if (entry.coverAssetId) {
      ids.add(entry.coverAssetId);
    }
  }
  return [...ids];
}

/** The device does not know which variants have no cost: it says so instead of an empty list. */
const STOCK_UNKNOWN_COST_OFFLINE =
  "Sem conexão. A lista de itens sem custo não carrega agora.";

/** Whether the list of the variants without a cost is one the device cannot answer. */
function unknownCostUnanswerable(
  filters: StockFilters,
  costUnavailable: boolean
): boolean {
  return filters.unknownCost && costUnavailable;
}

export const STOCK_NO_VARIANTS_TITLE = "Nenhum item cadastrado.";
export const STOCK_NO_VARIANTS_SUPPORT =
  "Cadastre um produto para controlar o estoque dele.";

/** Which balance choices can hide a variant that exists. */
const BALANCE_NARROWS: Record<StockFilter, boolean> = {
  all: false,
  low: true,
  with_stock: true,
  without_stock: true,
};

/** Whether the balance or the cost filter can hide a variant that exists; the archived switch only adds to the list. */
function narrowsList(filters: StockFilters): boolean {
  return filters.unknownCost || BALANCE_NARROWS[filters.stock];
}

export function stockEmptyMessage(
  filters: StockFilters,
  costUnavailable = false
): string {
  const query = filters.query.trim();
  if (unknownCostUnanswerable(filters, costUnavailable)) {
    return STOCK_UNKNOWN_COST_OFFLINE;
  }
  if (query !== "") {
    return narrowsList(filters)
      ? `Nenhum item encontrado para “${query}” com estes filtros.`
      : `Nenhum item com “${query}”.`;
  }
  if (filters.unknownCost) {
    return filters.stock === "all"
      ? "Todos os itens têm custo."
      : "Nenhum item sem custo com esse saldo.";
  }
  if (filters.stock === "with_stock") {
    return "Nenhum item com saldo. Tire o filtro para ver os itens e dar entrada no estoque.";
  }
  if (filters.stock === "low") {
    return "Nenhum item com saldo baixo.";
  }
  if (filters.stock === "without_stock") {
    return "Todos os itens têm saldo.";
  }
  return `${STOCK_NO_VARIANTS_TITLE} ${STOCK_NO_VARIANTS_SUPPORT}`;
}

export type StockListView =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | {
      kind: "empty";
      /** A balance or cost filter left the list empty: the screen offers to take every pill out. */
      clearFilters: boolean;
      message: string;
      /** The way out of a search by text alone that found nothing: the form of a new product. */
      newProductHref?: string;
      showCatalogLink: boolean;
    }
  | { kind: "ready"; rows: StockRow[] };

export function stockListView(
  state: StockListState,
  filters: StockFilters,
  costUnavailable = false,
  lowStockThreshold: LowStockThreshold = null
): StockListView {
  if (state.status === "loading") {
    return { kind: "loading" };
  }
  if (state.status === "error") {
    return {
      kind: "error",
      message: state.error ?? "Não foi possível carregar o estoque.",
    };
  }
  if (state.entries.length === 0) {
    const readFor = state.readFilters ?? filters;
    const searched = readFor.query.trim() !== "";
    const unfiltered =
      !searched && readFor.stock === "all" && !readFor.unknownCost;
    const narrowed = narrowsList(readFor);
    // only an answer that stands: none while the list is read again, nor after that read failed
    const offersNewProduct = searched && !narrowed && state.refresh === "idle";
    return {
      kind: "empty",
      clearFilters: narrowed,
      message: stockEmptyMessage(readFor, costUnavailable),
      ...(offersNewProduct ? { newProductHref: NEW_PRODUCT_HREF } : {}),
      showCatalogLink: unfiltered,
    };
  }
  return {
    kind: "ready",
    rows: stockRows(state.entries, costUnavailable, lowStockThreshold),
  };
}

/**
 * The state of the one framed list, or null when the screen draws no frame (the read failed, or there is no variant
 * at all and the empty state takes its place). One frame for every state keeps the count's live region mounted, so a
 * screen reader hears it change between the list and a search with no result.
 */
export function framedListState(
  view: StockListView
): "filtered-empty" | "loading" | "rows" | null {
  switch (view.kind) {
    case "loading":
      return "loading";
    case "ready":
      return "rows";
    case "empty":
      return view.showCatalogLink ? null : "filtered-empty";
    default:
      return null;
  }
}

export interface StockMoreView {
  busy: boolean;
  error: string | null;
  label: string;
  /** The list on screen could not be read again for the same filter: it may be out of date. */
  refreshFailed: boolean;
  /** The first page is being read again under the list that is showing. */
  refreshing: boolean;
  visible: boolean;
}

/** The button is hidden, not disabled, until the list on screen was read for the filter in force. */
export function stockMoreView(
  state: StockListState,
  listKey: string
): StockMoreView {
  return {
    busy: state.loadingMore,
    error: state.moreError,
    label: state.loadingMore ? "Carregando…" : "Carregar mais",
    refreshFailed: state.status === "ready" && state.refresh === "failed",
    refreshing: state.status === "ready" && state.refresh === "loading",
    visible:
      state.status === "ready" &&
      state.listKey === listKey &&
      state.refresh === "idle" &&
      state.nextCursor !== null,
  };
}

/**
 * "12 itens" caption above the list; with more pages it says "12 itens · há mais", since the number alone
 * would read as the total, as the sales history and the expenses do. Without a connection and with "Sem custo"
 * on there is no count: the device does not know how many variants lack a cost, and a zero would be invented.
 */
export function stockCountText(
  state: StockListState,
  filters: StockFilters = defaultStockFilters,
  costUnavailable = false
): string | null {
  if (unknownCostUnanswerable(filters, costUnavailable)) {
    return null;
  }
  const count = state.entries.length;
  const shown = quantityText(count, "item", "itens");
  return state.nextCursor === null ? shown : `${shown} · há mais`;
}

/* -------------------------------------------------------------------------- */
/* "Precisa de ação"                                                          */
/* -------------------------------------------------------------------------- */

/** The most variants one read of the strip counts: a page; a full page says "100 ou mais". */
const STOCK_ATTENTION_PAGE_SIZE = 100;

/** Variants of one kind that need attention: as many as came, and whether the page was full. */
export interface VariantCount {
  count: number;
  more: boolean;
}

export interface StockAttention {
  /** Variants at or under the limit of the warning; absent while the warning is off, and the strip then does not read it. */
  lowStock?: VariantCount;
  unknownCost: VariantCount;
  withoutStock: VariantCount;
}

export type StockAttentionKind = "low-stock" | "unknown-cost" | "without-stock";

/** The reads behind the strip: variants of active products with no balance, with a low one, and with no known cost. */
export function stockAttentionRequest(
  organizationId: string,
  kind: StockAttentionKind
): ListBalancesInput {
  return {
    limit: STOCK_ATTENTION_PAGE_SIZE,
    organizationId,
    productStatus: "active",
    ...(kind === "unknown-cost"
      ? { cost: "unknown" as const }
      : {
          stock:
            kind === "low-stock"
              ? ("low" as const)
              : ("without_stock" as const),
        }),
  };
}

export function variantCount(page: StockPage): VariantCount {
  return {
    count: page.entries.length,
    more: page.nextCursor !== null,
  };
}

export interface StockAttentionLink {
  /** The address that opens the list already filtered; the strip applies the same filter without leaving. */
  href: string;
  id: StockAttentionKind;
  text: string;
}

function countText(page: VariantCount): string {
  return page.more
    ? `${STOCK_ATTENTION_PAGE_SIZE} ou mais`
    : formatQuantity(page.count);
}

/**
 * "1 item sem saldo", "1 com saldo baixo" and "1 sem custo": the noun is said once, by the first of them, and the
 * low balance sits between the other two. Empty when nothing needs attention, and the strip then does not show.
 */
export function stockAttentionLinks(
  attention: StockAttention
): StockAttentionLink[] {
  const kinds = [
    {
      count: attention.withoutStock,
      href: "/inventory?filtro=sem-saldo",
      id: "without-stock",
      reason: "sem saldo",
    },
    {
      count: attention.lowStock ?? { count: 0, more: false },
      href: "/inventory?filtro=saldo-baixo",
      id: "low-stock",
      reason: "com saldo baixo",
    },
    {
      count: attention.unknownCost,
      href: "/inventory?filtro=sem-custo",
      id: "unknown-cost",
      reason: "sem custo",
    },
  ] as const;
  return kinds
    .filter((kind) => kind.count.count > 0)
    .map((kind, position) => {
      const noun =
        position === 0
          ? ` ${kind.count.count === 1 && !kind.count.more ? "item" : "itens"}`
          : "";
      return {
        href: kind.href,
        id: kind.id,
        text: `${countText(kind.count)}${noun} ${kind.reason}`,
      };
    });
}
