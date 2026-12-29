import { hasCapabilityForRole } from "@polaris/domain/authorization/capabilities";
import ArrowRightIcon from "lucide-react/dist/esm/icons/arrow-right";
import {
  type ReactElement,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/ui/button";
import { ListBlock } from "@/ui/list-block";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { ResultAlert } from "@/ui/result-notice";
import {
  dropNavigationState,
  navigateInApp,
  readNavigationState,
} from "../app-shell/address";
import { OfflineNotice } from "../app-shell/offline-notice";
import { PageLoading } from "../app-shell/page-loading";
import { ScreenTitle, TitleLine } from "../app-shell/screen-title";
import {
  HISTORY_PERIOD_STATE,
  HISTORY_STATUS_STATE,
  type Period,
  periodFromState,
  periodRangeLabel,
  RESULT_PERIOD_STATE,
  rangeProblem,
} from "../dashboard/result-period";
import { useCurrentOrganization } from "../lib/current-organization";
import {
  LIST_REFRESH_FAILED_TEXT,
  LIST_REFRESHING_TEXT,
} from "../lib/list-refresh-text";
import { useListReturn, useScrollBackOnce } from "../lib/list-return";
import type { ListOpening } from "../lib/list-return-storage";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { useLoadMoreFocus } from "../lib/use-load-more-focus";
import { useStoreToday } from "../lib/use-store-today";
import type { Outbox } from "../offline/outbox/outbox";
import {
  type LocalWorkspace,
  useLocalWorkspace,
} from "../offline/runtime/use-local-workspace";
import { pendingSales } from "../offline/sale-confirm";
import {
  clearHistoryReturn,
  type HistoryReturn,
  historyFromListOpening,
  historyListChoice,
  readHistoryReturn,
  rememberHistoryReturn,
} from "./history-return";
import { SavedSalesCard } from "./offline-sale-panels";
import { sessionStorageOrNull } from "./sale-attempt-storage";
import { HistoryEmptyCard, HistoryNothingYet } from "./sale-history-empty";
import { HistoryFiltersBar } from "./sale-history-filters";
import {
  type LinkFocus,
  SaleHistoryList,
  SaleHistoryNoRows,
} from "./sale-history-list";
import {
  emptyHistoryFilters,
  type HistoryFilters,
  type HistoryFooterView,
  type HistoryView,
  historyFooterView,
  historyListCount,
  historyListTitle,
  historyView,
  type LoadMoreView,
  loadMoreView,
  PERIOD_TOTAL_HELP,
  PERIOD_TOTAL_LABEL,
  periodTotalPeriod,
  statusFromState,
} from "./sale-history-model";
import { useHistoryPeriodTotal } from "./use-history-period-total";
import { useSaleHistory } from "./use-sale-history";

function OfflineHistoryNotice() {
  return (
    <OfflineNotice>
      Vendas recentes guardadas neste aparelho (as 100 mais recentes, canceladas
      incluídas). Detalhes, busca por produto e vendas antigas só com conexão.
    </OfflineNotice>
  );
}

const RESULT_LINK_CLASS = cn(
  buttonVariants({ size: "sm", variant: "ghost" }),
  "w-fit"
);

/** "Ver o resultado deste período": a line of its own under the pills, since everything in the row of the pills filters. */
function ResultLink({
  focus,
  period,
  today,
}: {
  focus: LinkFocus;
  period: Period;
  today: string;
}) {
  const handleClick = useCallback(
    () => navigateInApp("/dashboard", { [RESULT_PERIOD_STATE]: period }),
    [period]
  );
  return (
    <button
      aria-label={`Ver o resultado deste período, de ${periodRangeLabel(period, today)}`}
      className={RESULT_LINK_CLASS}
      data-history-result-link=""
      onBlur={focus.onBlur}
      onClick={handleClick}
      onFocus={focus.onFocus}
      type="button"
    >
      Ver o resultado deste período
      <ArrowRightIcon aria-hidden="true" className="size-4" />
    </button>
  );
}

/** The period of the pill, when the Resultado can read it: both ends, in order, within its limit of a year. */
function resultPeriodOf(filters: { from: string; to: string }): Period | null {
  return filters.from !== "" &&
    filters.to !== "" &&
    rangeProblem(filters.from, filters.to) === null
    ? { from: filters.from, to: filters.to }
    : null;
}

/** With the chevron on the rows (16 px and a gap of 8, 12 from 760 px), the total ends where their figures end. */
const TOTAL_UNDER_VALUES =
  "pr-[calc(0.625rem+1.5rem)] md:pr-[calc(1rem+1.75rem)]";

/** The total as the last line of the frame: a plain call, not a component, because the frame takes the total by the type of its child. */
function historyTotalLine(view: HistoryFooterView, className?: string) {
  return (
    <ListBlock.Total
      className={className}
      count={view.count}
      help={
        view.hasHelp
          ? { about: PERIOD_TOTAL_LABEL, text: PERIOD_TOTAL_HELP }
          : undefined
      }
      label={view.label}
      note={view.note}
      notice={view.notice}
      value={view.value}
      valueLoading={view.valueLoading}
    />
  );
}

/** No filter on: only the empty state. A filter, a search or a period with no result: the frame with the sentence and the total. */
function HistoryNoSales({
  footer,
  onClearFilters,
  refreshing,
  title,
  view,
}: {
  footer: HistoryFooterView;
  onClearFilters: () => void;
  refreshing: boolean;
  title: string;
  view: Extract<HistoryView, { kind: "empty" }>;
}) {
  if (!view.clearFilters) {
    return <HistoryNothingYet view={view} />;
  }
  return (
    <SaleHistoryNoRows
      count={shownCount(view, false, refreshing)}
      notice={<HistoryEmptyCard onClearFilters={onClearFilters} view={view} />}
      state="filtered-empty"
      title={title}
      total={historyTotalLine(footer)}
    />
  );
}

/** The count beside the title, or the refresh sentence in its place while the first page is read again. */
function shownCount(
  view: HistoryView,
  hasMore: boolean,
  refreshing: boolean
): string {
  return refreshing ? LIST_REFRESHING_TEXT : historyListCount(view, hasMore);
}

/** "Carregando mais vendas…" is only for the screen reader, the button already says "Carregando…". The refresh reads in the count; a list with no frame has none, so there the sentence stays in view, the only sign that the empty state is not the server's answer yet. */
function HistoryWaitStatus({
  busy,
  refreshing,
  view,
}: {
  busy: boolean;
  refreshing: boolean;
  view: HistoryView;
}) {
  const frameless = view.kind === "empty" && !view.clearFilters;
  return (
    <div aria-live="polite" role="status">
      {busy ? <p className="sr-only">Carregando mais vendas…</p> : null}
      {refreshing && frameless ? (
        <p className="text-muted-foreground">{LIST_REFRESHING_TEXT}</p>
      ) : null}
    </div>
  );
}

/** "Carregar mais" goes in the frame, before the total; a list with no rows to frame keeps it below. */
function placeLoadMore(framed: boolean, button: ReactElement | null) {
  return framed
    ? { inFrame: button, outside: null }
    : { inFrame: null, outside: button };
}

/** "Carregar mais", the retry of the refresh warning and the retry of the full-screen error never show together, and a re-read always passes through a loading render between them, so the hook sees one render with none. */
function hasFocusableControl(
  more: LoadMoreView,
  fullScreenError: boolean
): boolean {
  return more.visible || more.refreshFailed || fullScreenError;
}

function returnedFilters(
  returned: HistoryReturn | null
): HistoryFilters | null {
  return returned
    ? { ...returned.filters, status: statusFromState(returned.filters.status) }
    : null;
}

/**
 * The filters the Histórico opens with: what "Voltar" of the detail gives back or "Ver compras" of a customer left,
 * else what the browser's "voltar" finds in this step of the history,
 * else the period (and, from the Resultado, the situation) left in the entry, else none. What was given back is dropped once the page is on screen, as the
 * navigation state is: a reload opens the page as the menu opens it.
 */
function useOpeningHistory(
  organizationId: string,
  steppedBack: ListOpening | null
): {
  filters: HistoryFilters;
  scrollY: number;
} {
  const [opening] = useState(() => {
    const returned =
      readHistoryReturn(sessionStorageOrNull(), organizationId) ??
      historyFromListOpening(steppedBack);
    const period = periodFromState(readNavigationState(HISTORY_PERIOD_STATE));
    const status = statusFromState(readNavigationState(HISTORY_STATUS_STATE));
    return {
      filters: returnedFilters(returned) ?? {
        ...emptyHistoryFilters,
        ...(period ? { from: period.from, to: period.to } : {}),
        status,
      },
      scrollY: returned?.scrollY ?? 0,
    };
  });
  useEffect(() => {
    dropNavigationState(HISTORY_PERIOD_STATE);
    dropNavigationState(HISTORY_STATUS_STATE);
    clearHistoryReturn(sessionStorageOrNull());
  }, []);
  return opening;
}

function useRememberHistoryOnOpen(
  organizationId: string,
  filters: HistoryFilters,
  remember: ListReturn["remember"]
): (saleId: string) => void {
  const filtersNow = useRef(filters);
  filtersNow.current = filters;
  return useCallback(
    (saleId: string) => {
      rememberHistoryReturn(sessionStorageOrNull(), organizationId, saleId, {
        filters: filtersNow.current,
        scrollY: window.scrollY,
      });
      remember(historyListChoice(filtersNow.current));
    },
    [organizationId, remember]
  );
}

/** "Carregar mais" keeps the focus while it reads and hands it to the first sale of the new page; the second tap is ignored. */
function useHistoryLoadMore(
  more: LoadMoreView,
  view: HistoryView,
  loadMore: () => void,
  pageFocus: ReturnType<typeof useFocusTitleWhenGone>
) {
  const moreFocus = useLoadMoreFocus({
    controlSelector: "a[href]",
    failed: more.error !== null,
    loading: more.busy,
    pageFocus,
    rowCount: view.kind === "ready" ? view.rows.length : 0,
    rowSelector: "[data-sale-id]",
  });
  const handleLoadMore = useCallback(() => {
    if (!more.busy) {
      loadMore();
    }
  }, [loadMore, more.busy]);
  return { handleLoadMore, moreFocus };
}

/**
 * The server's list does not follow the device, so a kept sale that leaves the queue (sent, or discarded elsewhere)
 * asks for another read. Only the same queue is compared: its first reading, another store and a lost copy say nothing
 * of a send.
 */
function useReadAgainAfterSend(
  workspace: LocalWorkspace | null,
  reload: () => void
): void {
  const held = useRef<{ ids: string[]; outbox: Outbox } | null>(null);
  useEffect(() => {
    const outbox = workspace?.stores?.outbox;
    if (!outbox) {
      return;
    }
    let current = true;
    pendingSales(outbox)
      .then((found) => {
        if (!current) {
          return;
        }
        const ids = found.map((sale) => sale.commandId);
        const before = held.current;
        held.current = { ids, outbox };
        if (
          before?.outbox === outbox &&
          before.ids.some((id) => !ids.includes(id))
        ) {
          reload();
        }
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [reload, workspace]);
}

/**
 * A new first page drops the rows past it, maybe the one with the focus: this looks when a reading ends and sends the
 * lost focus to the title.
 */
function useRowFocus(
  linkFocus: LinkFocus,
  refreshing: boolean,
  title: RefObject<HTMLHeadingElement | null>
): LinkFocus {
  const dropped = useFocusTitleWhenGone(refreshing, title);
  return {
    onBlur: (event) => {
      linkFocus.onBlur(event);
      dropped.onBlur(event);
    },
    onFocus: () => {
      linkFocus.onFocus();
      dropped.onFocus();
    },
  };
}

type ListReturn = ReturnType<typeof useListReturn>;

/** Newest-first list of confirmed and cancelled sales, filterable on the server. */
export function SaleHistoryPage() {
  const { organizationId } = useCurrentOrganization();
  const { opening, remember } = useListReturn("sale-history", organizationId);
  // only a step back to a list that was left waits, for the server to say who is signed in
  if (opening === undefined) {
    return <PageLoading />;
  }
  return <SaleHistoryScreen remember={remember} steppedBack={opening} />;
}

function SaleHistoryScreen({
  remember,
  steppedBack,
}: {
  remember: ListReturn["remember"];
  steppedBack: ListOpening | null;
}) {
  const { organization, organizationId } = useCurrentOrganization();
  const today = useStoreToday(organization.timezone);
  const workspace = useLocalWorkspace(organizationId);
  // The server's history whenever it is reachable; only without a connection
  // the device's window of recent sales.
  const offlineWorkspace =
    workspace !== null && !workspace.online ? workspace : null;
  const offline = offlineWorkspace !== null;
  const opening = useOpeningHistory(organizationId, steppedBack);
  const {
    filters,
    listKey,
    loadMore,
    reload,
    reloadVersion,
    setFilters,
    state,
  } = useSaleHistory(organizationId, offlineWorkspace, opening.filters);
  useReadAgainAfterSend(workspace, reload);
  const resultPeriod =
    offline || !hasCapabilityForRole(organization.role, "report:read")
      ? null
      : resultPeriodOf(filters);
  const periodRead = useHistoryPeriodTotal(
    organizationId,
    offline ? null : periodTotalPeriod(filters),
    reloadVersion
  );
  const view = historyView(state, filters);
  const listTitle = historyListTitle(filters);
  const footer = historyFooterView({
    filters,
    listLoading: view.kind === "loading",
    offline,
    read: periodRead,
    sales: state.sales,
  });
  const handleClearFilters = useCallback(
    () => setFilters(emptyHistoryFilters),
    [setFilters]
  );
  const more = loadMoreView(state, listKey);
  const refreshingList = more.refreshing && !offline;
  const handleOpenSale = useRememberHistoryOnOpen(
    organizationId,
    filters,
    remember
  );
  useScrollBackOnce(view.kind === "ready", opening.scrollY);
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(
    hasFocusableControl(more, view.kind === "error")
  );
  const linkFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    !offline,
    focus.title
  );
  const rowFocus = useRowFocus(linkFocus, more.refreshing, focus.title);
  const { handleLoadMore, moreFocus } = useHistoryLoadMore(
    more,
    view,
    loadMore,
    focus
  );

  const loadMoreButton = more.visible ? (
    <Button
      aria-disabled={more.busy || undefined}
      onBlur={moreFocus.onBlur}
      onClick={handleLoadMore}
      onFocus={moreFocus.onFocus}
      type="button"
      variant="ghost"
    >
      {more.label}
    </Button>
  ) : null;
  const loadMoreSlots = placeLoadMore(view.kind === "ready", loadMoreButton);

  return (
    <div className="grid gap-4" ref={moreFocus.root}>
      <header className="grid gap-1">
        <TitleLine>
          <ScreenTitle ref={focus.title} tabIndex={-1}>
            Histórico de vendas
          </ScreenTitle>
        </TitleLine>
      </header>
      {offline ? <OfflineHistoryNotice /> : null}
      <SavedSalesCard countStyle="items" workspace={workspace} />
      <HistoryFiltersBar
        filters={filters}
        offline={offline}
        onChange={setFilters}
        onClearAll={handleClearFilters}
        today={today}
      />
      {resultPeriod ? (
        <ResultLink focus={linkFocus} period={resultPeriod} today={today} />
      ) : null}
      {more.refreshFailed ? (
        <ReadErrorNotice
          message={LIST_REFRESH_FAILED_TEXT}
          onBlur={focus.onBlur}
          onFocus={focus.onFocus}
          onRetry={reload}
          tone="warning"
        />
      ) : null}
      {view.kind === "loading" ? (
        <SaleHistoryNoRows
          chevron={!offline}
          count={historyListCount(view, false)}
          state="loading"
          title={listTitle}
          total={historyTotalLine(
            footer,
            offline ? undefined : TOTAL_UNDER_VALUES
          )}
        />
      ) : null}
      {view.kind === "error" ? (
        <ReadErrorNotice
          message={view.message}
          onBlur={focus.onBlur}
          onFocus={focus.onFocus}
          onRetry={reload}
        />
      ) : null}
      {view.kind === "empty" ? (
        <HistoryNoSales
          footer={footer}
          onClearFilters={handleClearFilters}
          refreshing={refreshingList}
          title={listTitle}
          view={view}
        />
      ) : null}
      {view.kind === "ready" ? (
        <SaleHistoryList
          count={shownCount(view, state.hasMore, refreshingList)}
          footer={historyTotalLine(
            footer,
            offline ? undefined : TOTAL_UNDER_VALUES
          )}
          linkFocus={rowFocus}
          loadMore={loadMoreSlots.inFrame}
          offline={offline}
          onOpen={handleOpenSale}
          rows={view.rows}
          title={listTitle}
        />
      ) : null}
      <HistoryWaitStatus
        busy={more.busy}
        refreshing={refreshingList}
        view={view}
      />
      {more.error ? <ResultAlert tone="error">{more.error}</ResultAlert> : null}
      {loadMoreSlots.outside}
    </div>
  );
}
