import type {
  PolarisRpcClient,
  SaleDetailReadModel,
  SaleListEntryReadModel,
} from "@polaris/contracts";
import { type Period, rangeProblem } from "../dashboard/result-period";
import { quantityText } from "../lib/count-text";
import {
  formatBrlAmount,
  formatCalendarDateTime,
  formatInstant,
} from "../lib/format";
import {
  canLoadMorePaged,
  initialPagedList,
  type PagedListState,
  type PagedPage,
  pagedLoaded,
  pagedLoadFailed,
  pagedLoading,
  pagedMoreFailed,
  pagedMoreLoaded,
  pagedMoreStarted,
} from "../lib/paged-list";
import { personInitials } from "../lib/person-initials";
import { plainReadErrorMessage, rpcErrorReason } from "../lib/rpc-error";
import { sumBrlAmounts } from "../lib/sum-brl";
import { cancellationReasonLabel } from "./sale-cancellation-model";
import {
  type ConfirmedSaleView,
  confirmedSaleView,
  displayItemLabel,
  loadErrorMessage,
  localDay,
  SALE_METHOD_CARDS,
  SALE_NOT_FOUND_TEXT,
} from "./sale-form-model";
import {
  type ReturnTableRow,
  returnPanelKey,
  returnReasonLabel,
  returnTableRows,
  totalAvailable,
} from "./sale-return-model";

export const SALES_PAGE_SIZE = 50;

const methodLabels = new Map<string, string>(SALE_METHOD_CARDS);

/** Shown beside Confirmada/Cancelada when the sale has at least one return. */
const RETURNS_BADGE = "Com devoluções";

/** Where a sale's detail lives. The ID is not customer data. */
export function saleDetailHref(saleId: string): string {
  return `/sales/detail?saleId=${saleId}`;
}

/* -------------------------------------------------------------------------- */
/* List state                                                                 */
/* -------------------------------------------------------------------------- */

export interface SalePage {
  hasMore: boolean;
  sales: readonly SaleListEntryReadModel[];
}

export interface HistoryState {
  hasMore: boolean;
  /** The filter the rows on screen were read for; `null` while no first page has arrived. */
  listKey: string | null;
  list: "error" | "loading" | "ready";
  listError: string | null;
  loadingMore: boolean;
  /** A failed "load more" while a list is already showing. */
  moreError: string | null;
  /** The first page being read again under a list that is already showing, or that read having failed for the same filter. */
  refresh: "failed" | "idle" | "loading";
  sales: SaleListEntryReadModel[];
}

function toCore(
  state: HistoryState
): PagedListState<SaleListEntryReadModel, true> {
  return {
    error: state.listError,
    listKey: state.listKey,
    loadingMore: state.loadingMore,
    moreError: state.moreError,
    next: state.hasMore ? true : null,
    refresh: state.refresh,
    rows: state.sales,
    status: state.list,
  };
}

type HistoryCoreKey =
  | "hasMore"
  | "list"
  | "listError"
  | "listKey"
  | "loadingMore"
  | "moreError"
  | "refresh"
  | "sales";

function fromCore(
  state: Omit<HistoryState, HistoryCoreKey> &
    Partial<Pick<HistoryState, "sales">>,
  core: PagedListState<SaleListEntryReadModel, true>
): HistoryState {
  return {
    ...state,
    hasMore: core.next !== null,
    list: core.status,
    listError: core.error,
    listKey: core.listKey,
    loadingMore: core.loadingMore,
    moreError: core.moreError,
    refresh: core.refresh,
    sales: core.rows === state.sales ? state.sales : [...core.rows],
  };
}

function corePage(page: SalePage): PagedPage<SaleListEntryReadModel, true> {
  return { next: page.hasMore ? true : null, rows: page.sales };
}

export function initialHistoryState(): HistoryState {
  return fromCore({}, initialPagedList());
}

/** Starts a (re)load of the first page; a showing list stays visible until it answers. */
export function historyLoading(state: HistoryState): HistoryState {
  return fromCore(state, pagedLoading(toCore(state)));
}

/** The first page replaces the rows, the filter they belong to and the offset together. */
export function historyLoaded(
  state: HistoryState,
  page: SalePage,
  listKey: string
): HistoryState {
  return fromCore(state, pagedLoaded(toCore(state), corePage(page), listKey));
}

/**
 * A first page that failed. For the same filter the rows stay (they are its
 * own) and say they may be out of date; for another filter they leave, since
 * the filters would show one period and the rows another. `source` is where the page was being read from.
 */
export function historyLoadFailed(
  state: HistoryState,
  error: unknown,
  listKey: string,
  source: "device" | "server" = "server"
): HistoryState {
  const message =
    source === "device"
      ? plainReadErrorMessage("as vendas")
      : loadErrorMessage(error, "as vendas");
  return fromCore(state, pagedLoadFailed(toCore(state), message, listKey));
}

export function nextOffset(state: HistoryState): number {
  return state.sales.length;
}

/** Only the next page of the list on screen, and only when that list was read for the filter in force. */
export function canLoadMore(state: HistoryState, listKey: string): boolean {
  return canLoadMorePaged(toCore(state), listKey);
}

export function loadMoreStarted(
  state: HistoryState,
  listKey: string
): HistoryState {
  const core = toCore(state);
  const started = pagedMoreStarted(core, listKey);
  return started === core ? state : fromCore(state, started);
}

/** Appends a page, skipping sales already shown. */
export function moreLoaded(state: HistoryState, page: SalePage): HistoryState {
  return fromCore(
    state,
    pagedMoreLoaded(toCore(state), corePage(page), (sale) => sale.id)
  );
}

export function moreLoadFailed(
  state: HistoryState,
  error: unknown
): HistoryState {
  return fromCore(
    state,
    pagedMoreFailed(toCore(state), loadErrorMessage(error, "mais vendas"))
  );
}

/* -------------------------------------------------------------------------- */
/* Filters                                                                    */
/* -------------------------------------------------------------------------- */

export type HistoryStatusFilter =
  | ""
  | "cancelled"
  | "confirmed"
  | "with_returns";

export const HISTORY_STATUS_FILTERS: ReadonlyArray<
  readonly [HistoryStatusFilter, string]
> = [
  ["", "Todas"],
  ["confirmed", "Confirmadas"],
  ["cancelled", "Canceladas"],
  ["with_returns", "Com devoluções"],
];

/** A situation taken from a navigation state: one of the real ones that narrows the list; "" (no filter) otherwise. */
export function statusFromState(value: unknown): HistoryStatusFilter {
  const status = HISTORY_STATUS_FILTERS.find(
    ([candidate]) => candidate !== "" && candidate === value
  );
  return status ? status[0] : "";
}

export interface HistoryFilters {
  /** Part of the current customer's name; with `customerId`, that customer's name, only for the pill to show. */
  customer: string;
  /** The sales of this one customer, whatever the name; absent when the filter is the name. */
  customerId?: string | undefined;
  /** First commercial date, YYYY-MM-DD, or empty. */
  from: string;
  /** Part of an item's label (product and variant). */
  query: string;
  status: HistoryStatusFilter;
  /** Last commercial date, YYYY-MM-DD, or empty. */
  to: string;
}

export const emptyHistoryFilters: HistoryFilters = {
  customer: "",
  customerId: undefined,
  from: "",
  query: "",
  status: "",
  to: "",
};

export function activeFilterCount(filters: HistoryFilters): number {
  return [
    filters.from !== "" || filters.to !== "",
    filters.status !== "",
    filters.customer.trim() !== "",
    filters.query.trim() !== "",
  ].filter(Boolean).length;
}

type ListInput = Parameters<PolarisRpcClient["sale"]["list"]>[0];

/** Server limit for `customerQuery` and `query` of `sale.list`: a longer text is refused. */
export const HISTORY_QUERY_MAX = 100;

/** The list request: only the filters in use are sent. */
export function historyListRequest(
  organizationId: string,
  filters: HistoryFilters,
  offset: number
): ListInput {
  const { customerId } = filters;
  const customerQuery = customerId
    ? ""
    : filters.customer.trim().slice(0, HISTORY_QUERY_MAX);
  const query = filters.query.trim().slice(0, HISTORY_QUERY_MAX);
  return {
    limit: SALES_PAGE_SIZE,
    offset,
    organizationId,
    ...(customerId ? { customerId } : {}),
    ...(customerQuery === "" ? {} : { customerQuery }),
    ...(filters.from === "" ? {} : { occurredFrom: filters.from }),
    ...(filters.to === "" ? {} : { occurredTo: filters.to }),
    ...(query === "" ? {} : { query }),
    ...(filters.status === "" ? {} : { status: filters.status }),
  };
}

/* -------------------------------------------------------------------------- */
/* List views                                                                 */
/* -------------------------------------------------------------------------- */

export interface HistoryRow {
  /** The sale was dated before the day it was confirmed on the server. */
  backdated: boolean;
  /** The two letters of the circle of the row, empty when the sale has no customer name (the circle is left blank). */
  customerInitials: string;
  customerText: string;
  /** The commercial date (the organization's calendar day) and the local time of the sale, joined as `formatInstant` joins them, e.g. `14/10/2026, 09:00`; the date alone when the time is unreadable. */
  dateTimeText: string;
  detailHref: string;
  id: string;
  /** Beside `itemName`, how many other items there are (empty with one item); without a name, the count of items. */
  itemCountText: string;
  /** The first item of the sale as it was sold, or null when the read did not carry it. */
  itemName: string | null;
  methodText: string;
  returnsBadge: string | null;
  /** The sale was paid in two or more parts: the list gives the methods a line of their own under the customer. */
  splitPayment: boolean;
  statusLabel: string;
  statusTone: "cancelled" | "confirmed";
  totalText: string;
}

function rowCustomerText(sale: SaleListEntryReadModel): string {
  if (sale.customerId === null) {
    return "Sem cliente";
  }
  return sale.customerName ?? "Cliente indisponível";
}

const methodLabel = (method: string) => methodLabels.get(method) ?? method;

/** One method as before; two or more parts join their methods by position ("Pix + Crédito"), equal methods included. */
function rowMethodText(sale: SaleListEntryReadModel): string {
  const methods = sale.paymentMethods ?? [];
  if (methods.length > 1) {
    return methods.map(methodLabel).join(" + ");
  }
  return sale.paymentMethod === null
    ? "Pagamento não informado"
    : methodLabel(sale.paymentMethod);
}

function rowItems({
  firstItemLabel,
  itemCount,
}: SaleListEntryReadModel): Pick<HistoryRow, "itemCountText" | "itemName"> {
  if (firstItemLabel === undefined) {
    return {
      itemCountText: quantityText(itemCount, "item", "itens"),
      itemName: null,
    };
  }
  const others = itemCount - 1;
  return {
    itemCountText:
      others === 0 ? "" : `e mais ${quantityText(others, "item", "itens")}`,
    itemName: displayItemLabel(firstItemLabel),
  };
}

export function historyRows(state: HistoryState): HistoryRow[] {
  return state.sales.map((sale) => ({
    backdated: sale.occurredOn < localDay(sale.confirmedAt),
    customerInitials: personInitials(sale.customerName ?? ""),
    customerText: rowCustomerText(sale),
    dateTimeText: formatCalendarDateTime(sale.occurredOn, sale.occurredAt),
    detailHref: saleDetailHref(sale.id),
    id: sale.id,
    ...rowItems(sale),
    methodText: rowMethodText(sale),
    returnsBadge: sale.hasReturns ? RETURNS_BADGE : null,
    splitPayment: (sale.paymentMethods?.length ?? 0) > 1,
    statusLabel: sale.status === "cancelled" ? "Cancelada" : "Confirmada",
    statusTone: sale.status,
    totalText: formatBrlAmount(sale.totalDue),
  }));
}

export interface HistoryTotal {
  /** "R$ 1.454,41", or null when an amount cannot be read. */
  totalText: string | null;
}

/**
 * The total of the sales on the screen: the confirmed ones only (a cancelled sale is not money), at the amount
 * each row shows (the total due, returns not taken off). The count of the screen is the one beside the title of the
 * list, so the footer carries the amount only.
 */
export function historyTotal(
  sales: readonly SaleListEntryReadModel[]
): HistoryTotal {
  const sum = sumBrlAmounts(
    sales
      .filter((sale) => sale.status !== "cancelled")
      .map((sale) => sale.totalDue)
  );
  return {
    totalText: sum === null ? null : formatBrlAmount(sum),
  };
}

function periodAlone(filters: HistoryFilters): boolean {
  return (
    filters.status === "" &&
    filters.customer.trim() === "" &&
    filters.query.trim() === "" &&
    filters.from !== "" &&
    filters.to !== ""
  );
}

/** Null unless the list filters by the period alone: the window the Resultado reads. */
export function periodTotalPeriod(filters: HistoryFilters): Period | null {
  return periodAlone(filters) && rangeProblem(filters.from, filters.to) === null
    ? { from: filters.from, to: filters.to }
    : null;
}

/** The period alone, but longer than the year the summary reads: the screen total stays and says why. */
function periodTooLong(filters: HistoryFilters): boolean {
  return (
    periodAlone(filters) &&
    rangeProblem(filters.from, filters.to) === "too_long"
  );
}

/** What the read of the period's net sales is doing; `idle` is a filter that has no period total. */
export type PeriodTotalRead =
  | { status: "idle" }
  | { status: "loading" }
  | { netSales: string; salesCount: number; status: "ready" }
  | { status: "failed" };

export const PERIOD_TOTAL_LABEL = "Vendas líquidas do período";
export const SCREEN_TOTAL_LABEL = "Total na tela";
export const PERIOD_TOTAL_HELP =
  "Vendas confirmadas do período, menos descontos e devoluções, até as feitas depois; igual ao Resultado. Não é a soma da lista: sem acréscimo, frete e canceladas.";
export const PERIOD_TOTAL_OFFLINE_NOTICE =
  "Sem conexão. O total soma só as vendas guardadas neste aparelho.";
export const PERIOD_TOTAL_TOO_LONG_NOTICE =
  "O total líquido do período vale para até 1 ano.";
export const PERIOD_TOTAL_FAILED_NOTICE =
  "Não foi possível ler o total do período agora.";
export const PRODUCT_TOTAL_NOTICE =
  "O total soma a venda inteira, com os outros itens.";

export interface HistoryFooterView {
  /** Empty while the period total is read; absent in the total of the screen, which has no count. */
  count?: string | undefined;
  hasHelp: boolean;
  label: string;
  note: string;
  notice: string;
  value: string | null;
  valueLoading: boolean;
}

function footerNotice(
  filters: HistoryFilters,
  offline: boolean,
  read: PeriodTotalRead
): string {
  if (read.status === "failed") {
    return PERIOD_TOTAL_FAILED_NOTICE;
  }
  if (offline && filters.from !== "" && filters.to !== "") {
    return PERIOD_TOTAL_OFFLINE_NOTICE;
  }
  return periodTooLong(filters) ? PERIOD_TOTAL_TOO_LONG_NOTICE : "";
}

/** The product filter picks whole sales, so their other items are in the sum too. */
function productTotalNotice(
  filters: HistoryFilters,
  offline: boolean,
  sales: readonly SaleListEntryReadModel[]
): string {
  const applies =
    !offline &&
    filters.query.trim() !== "" &&
    sales.some((sale) => sale.status !== "cancelled");
  return applies ? PRODUCT_TOTAL_NOTICE : "";
}

/**
 * Never pairs "Vendas líquidas do período" with the sum of the rows, nor "Total na tela" with the server figure. The
 * total of the screen is the label and the amount only: how many sales and how many were cancelled are said once, in
 * the count beside the title of the list.
 */
export function historyFooterView(input: {
  filters: HistoryFilters;
  listLoading: boolean;
  offline: boolean;
  read: PeriodTotalRead;
  sales: readonly SaleListEntryReadModel[];
  /** The rows on screen were read for another filter, and the read for this one has not answered. */
  staleRows?: boolean;
}): HistoryFooterView {
  const { filters, listLoading, offline, read, sales, staleRows } = input;
  if (read.status === "loading" || read.status === "ready") {
    return {
      count:
        read.status === "ready"
          ? quantityText(read.salesCount, "venda", "vendas")
          : "",
      hasHelp: true,
      label: PERIOD_TOTAL_LABEL,
      note: "",
      notice: "",
      value: read.status === "ready" ? formatBrlAmount(read.netSales) : null,
      valueLoading: read.status === "loading",
    };
  }
  const total = historyTotal(sales);
  const notice = listLoading
    ? ""
    : footerNotice(filters, offline, read) ||
      (staleRows ? "" : productTotalNotice(filters, offline, sales));
  return {
    hasHelp: false,
    label: SCREEN_TOTAL_LABEL,
    note: "",
    notice,
    value: listLoading ? null : (total.totalText ?? "—"),
    valueLoading: listLoading,
  };
}

export type HistoryView =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | {
      clearFilters: boolean;
      href: string | null;
      kind: "empty";
      message: string;
      support: string | null;
    }
  | { kind: "ready"; rows: HistoryRow[] };

export function historyView(
  state: HistoryState,
  filters: HistoryFilters = emptyHistoryFilters
): HistoryView {
  if (state.list === "loading") {
    return { kind: "loading" };
  }
  if (state.list === "error") {
    return {
      kind: "error",
      message: state.listError ?? "Não foi possível carregar as vendas.",
    };
  }
  if (state.sales.length === 0) {
    return activeFilterCount(filters) > 0
      ? {
          clearFilters: true,
          href: null,
          kind: "empty",
          message: "Nenhuma venda encontrada com estes filtros.",
          support: null,
        }
      : {
          clearFilters: false,
          href: "/sales",
          kind: "empty",
          message: "Nenhuma venda ainda.",
          support: "Registre a primeira venda para vê-la aqui.",
        };
  }
  return { kind: "ready", rows: historyRows(state) };
}

/**
 * The count beside the title of the list: the rows on the screen, never the figure the total sums (the cancelled ones
 * are rows, are said after the count, and are not summed; the period's figure from the server counts rows not loaded
 * yet). Empty while the list loads or failed, "0 vendas" for a list with no result.
 */
export function historyListCount(view: HistoryView, hasMore: boolean): string {
  if (view.kind === "loading" || view.kind === "error") {
    return "";
  }
  const rows = view.kind === "ready" ? view.rows.length : 0;
  const cancelled =
    view.kind === "ready"
      ? view.rows.filter((row) => row.statusTone === "cancelled").length
      : 0;
  const sales = quantityText(rows, "venda", "vendas");
  const cancelledText =
    cancelled > 0
      ? `, ${quantityText(cancelled, "cancelada", "canceladas")}`
      : "";
  return `${sales}${cancelledText}${hasMore && rows > 0 ? " · há mais" : ""}`;
}

/** The title of the list: "Vendas do período" only when a period is chosen, "Vendas" otherwise. */
export function historyListTitle(filters: HistoryFilters): string {
  return filters.from !== "" && filters.to !== ""
    ? "Vendas do período"
    : "Vendas";
}

export interface LoadMoreView {
  busy: boolean;
  error: string | null;
  label: string;
  /** The first page is being read again under the list that is showing. */
  refreshing: boolean;
  /** The list on screen could not be read again for the same filter: it may be out of date. */
  refreshFailed: boolean;
  visible: boolean;
}

/** The button is hidden, not disabled, until the list on screen was read for the filter in force. */
export function loadMoreView(
  state: HistoryState,
  listKey: string
): LoadMoreView {
  return {
    busy: state.loadingMore,
    error: state.moreError,
    label: state.loadingMore ? "Carregando…" : "Carregar mais",
    refreshFailed: state.list === "ready" && state.refresh === "failed",
    refreshing: state.list === "ready" && state.refresh === "loading",
    visible:
      state.list === "ready" &&
      state.hasMore &&
      state.listKey === listKey &&
      state.refresh === "idle",
  };
}

/* -------------------------------------------------------------------------- */
/* Detail                                                                     */
/* -------------------------------------------------------------------------- */

interface CancellationView {
  /** `wide` is a sentence, which takes the whole width of the card. */
  rows: Array<{ label: string; value: string; wide: boolean }>;
}

interface ReturnHistoryEntry {
  dateText: string;
  id: string;
  /** `text` is the whole line and starts with `label`, the item, and a colon. */
  lines: Array<{ key: string; label: string; text: string }>;
  noteText: string | null;
  reasonText: string;
}

export interface SaleDetailView {
  /** Set when every unit was already returned (nothing left to return). */
  allReturnedMessage: string | null;
  canCancel: boolean;
  /** A sale with returns is not cancelled as a whole; this says why. */
  cancelBlockedReason: string | null;
  cancellation: CancellationView | null;
  canReturn: boolean;
  hasReturns: boolean;
  returnPanelKey: string;
  returnRows: ReturnTableRow[];
  returnsBadge: string | null;
  returnsHistory: ReturnHistoryEntry[];
  sale: ConfirmedSaleView;
  saleId: string;
  statusLabel: string;
  statusTone: "cancelled" | "confirmed";
}

function cancellationView(
  cancellation: NonNullable<SaleDetailReadModel["cancellation"]>
): CancellationView {
  const rows = [
    {
      label: "Cancelada em",
      value: formatInstant(cancellation.cancelledAt),
      wide: false,
    },
    {
      label: "Motivo",
      value: cancellationReasonLabel(cancellation.reasonCode),
      wide: false,
    },
  ];
  if (cancellation.reasonNote !== null) {
    rows.push({
      label: "Observação",
      value: cancellation.reasonNote,
      wide: true,
    });
  }
  rows.push({
    label: "Estoque",
    value:
      "Voltou item a item, pelo custo registrado em cada item, exceto item de produto removido.",
    wide: true,
  });
  return { rows };
}

function returnedLineText(
  label: string,
  returned: number,
  restocked: number
): string {
  const returnedText = quantityText(returned, "devolvida", "devolvidas");
  const restockedText =
    restocked === 0
      ? "nenhuma voltou ao estoque"
      : `${quantityText(restocked, "voltou", "voltaram")} ao estoque`;
  return `${label}: ${returnedText}, ${restockedText}`;
}

function returnsHistory(
  detail: SaleDetailReadModel,
  labels: ReadonlyMap<number, string>
): ReturnHistoryEntry[] {
  return [...detail.returns]
    .sort((left, right) => right.returnedAt.localeCompare(left.returnedAt))
    .map((entry) => ({
      dateText: formatInstant(entry.returnedAt),
      id: entry.id,
      lines: entry.items.map((line) => {
        const label = labels.get(line.position) ?? `Item ${line.position + 1}`;
        return {
          key: `${entry.id}-${line.position}`,
          label,
          text: returnedLineText(
            label,
            line.returnedQuantity,
            line.restockedQuantity
          ),
        };
      }),
      noteText: entry.reasonNote,
      reasonText: returnReasonLabel(entry.reasonCode),
    }));
}

/**
 * What the page offers for cancelling the whole sale. Right after a success (a return) the page still holds the
 * old detail until the new one is read: it must not offer a second "Cancelar venda" for a state that is already
 * gone, so it waits (U-20).
 */
export function cancelOffer(
  view: Pick<SaleDetailView, "canCancel">,
  refreshing: boolean
): "none" | "panel" | "waiting" {
  if (!view.canCancel) {
    return "none";
  }
  return refreshing ? "waiting" : "panel";
}

/**
 * Display model of a sale, its cancellation and its returns. The confirmed
 * snapshot is never changed. A cancelled sale takes no returns, and a sale
 * with returns cannot be cancelled as a whole.
 */
export function saleDetailView(detail: SaleDetailReadModel): SaleDetailView {
  const cancelled = detail.cancellation !== null;
  const hasReturns = detail.returns.length > 0;
  const labels = new Map(
    detail.sale.items.map((item) => [
      item.position,
      displayItemLabel(item.productLabel),
    ])
  );
  const returnRows = returnTableRows(detail.returnSummary, labels);
  const available = totalAvailable(returnRows);
  return {
    allReturnedMessage:
      !cancelled && hasReturns && available === 0
        ? "Todas as unidades já foram devolvidas."
        : null,
    canCancel: !(cancelled || hasReturns),
    cancelBlockedReason:
      !cancelled && hasReturns ? "A venda já tem devoluções" : null,
    cancellation: detail.cancellation
      ? cancellationView(detail.cancellation)
      : null,
    canReturn: !cancelled && available > 0,
    hasReturns,
    returnPanelKey: returnPanelKey(returnRows),
    returnRows,
    returnsBadge: hasReturns ? RETURNS_BADGE : null,
    returnsHistory: returnsHistory(detail, labels),
    sale: confirmedSaleView({ ...detail.sale, replayed: false }),
    saleId: detail.sale.sale.id,
    statusLabel: cancelled ? "Cancelada" : "Confirmada",
    statusTone: cancelled ? "cancelled" : "confirmed",
  };
}

type SaleTimelineKind = "cancelled" | "registered" | "return" | "sale";

export interface SaleTimelineEvent {
  /** The instant, for the `datetime` of the line. */
  at: string;
  key: string;
  kind: SaleTimelineKind;
  label: string;
  /** Where the sale stands: the only dot with a color of its own. */
  tone: "cancelled" | "muted" | "sale";
  /** The device's local time, dd/mm/aaaa HH:mm, as the attribution history writes it. */
  timeText: string;
}

/** A confirmation less than this long after the sale says the same as "Venda feita", so it is not a line. */
const REGISTERED_GAP_MS = 60_000;

/** Newest first, a tie goes to the later step of the story. */
const TIMELINE_TIE_ORDER: Record<SaleTimelineKind, number> = {
  cancelled: 0,
  return: 1,
  registered: 2,
  sale: 3,
};

/**
 * What happened to a sale and when, newest first: made, registered (only when the server took it 60 s or more after
 * it happened), each return, cancelled. Two instants that are the same moment keep the order of the story, and the
 * comparison is by instant, not by day. The caller shows the list only with two events or more.
 */
export function saleTimelineEvents(
  detail: SaleDetailReadModel
): SaleTimelineEvent[] {
  const { confirmedAt, occurredAt } = detail.sale.sale;
  const cancelled = detail.cancellation !== null;
  const events: SaleTimelineEvent[] = [
    {
      at: occurredAt,
      key: "sale",
      kind: "sale",
      label: "Venda feita",
      timeText: formatInstant(occurredAt),
      tone: cancelled ? "muted" : "sale",
    },
  ];
  if (Date.parse(confirmedAt) - Date.parse(occurredAt) >= REGISTERED_GAP_MS) {
    events.push({
      at: confirmedAt,
      key: "registered",
      kind: "registered",
      label: "Confirmada no Polaris",
      timeText: formatInstant(confirmedAt),
      tone: "muted",
    });
  }
  for (const entry of detail.returns) {
    events.push({
      at: entry.returnedAt,
      key: `return-${entry.id}`,
      kind: "return",
      label: "Devolução",
      timeText: formatInstant(entry.returnedAt),
      tone: "muted",
    });
  }
  if (detail.cancellation) {
    events.push({
      at: detail.cancellation.cancelledAt,
      key: "cancelled",
      kind: "cancelled",
      label: "Cancelada",
      timeText: formatInstant(detail.cancellation.cancelledAt),
      tone: "cancelled",
    });
  }
  return events.sort(
    (left, right) =>
      Date.parse(right.at) - Date.parse(left.at) ||
      TIMELINE_TIE_ORDER[left.kind] - TIMELINE_TIE_ORDER[right.kind] ||
      left.key.localeCompare(right.key)
  );
}

/** Message for a sale that failed to load. */
export function detailLoadErrorMessage(error: unknown): string {
  return rpcErrorReason(error) === "sale_not_found"
    ? SALE_NOT_FOUND_TEXT
    : loadErrorMessage(error, "a venda");
}
