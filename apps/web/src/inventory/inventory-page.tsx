import type {
  InventoryBalanceEntryReadModel,
  InventoryBalanceReadModel,
} from "@polaris/contracts";
import PackageIcon from "lucide-react/dist/esm/icons/package";
import {
  type Dispatch,
  type MouseEvent,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { Block } from "@/ui/block";
import { EmptyState } from "@/ui/empty-state";
import { Figure } from "@/ui/figure";
import { HelpTip } from "@/ui/help-tip";
import { MoneyText } from "@/ui/hidden-values";
import { LabeledValue } from "@/ui/labeled-value";
import { LinkButton } from "@/ui/link-button";
import { ListBlock } from "@/ui/list-block";
import { ListNoResult, NoResultNotice } from "@/ui/list-notice";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { RefreshButton } from "@/ui/refresh-button";
import { ResultAlert } from "@/ui/result-notice";
import { SearchField } from "@/ui/search-field";
import { TextLink } from "@/ui/text-link";
import { NAME_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import { OfflineNotice } from "../app-shell/offline-notice";
import { PageLoading } from "../app-shell/page-loading";
import { ScreenTitle, TitleLine } from "../app-shell/screen-title";
import {
  ProductThumbnail,
  useThumbnailSequence,
} from "../catalog/product-thumbnail";
import {
  STOCK_QUERY_MAX,
  stockProductLinks,
} from "../catalog/products-link-model";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { useCurrentOrganization } from "../lib/current-organization";
import { useListReturn, useScrollBackOnce } from "../lib/list-return";
import type { ListOpening } from "../lib/list-return-storage";
import type { LowStockThreshold } from "../lib/low-stock";
import { focusLater } from "../lib/focus";
import {
  LIST_REFRESH_FAILED_TEXT,
  LIST_REFRESHING_TEXT,
} from "../lib/list-refresh-text";
import { useMediaThumbsEnabled } from "../lib/media-thumbs-flag";
import { isPlainClick } from "../lib/plain-click";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { useLoadMoreFocus } from "../lib/use-load-more-focus";
import { useStoreToday } from "../lib/use-store-today";
import {
  type LocalWorkspace,
  useLocalWorkspace,
} from "../offline/runtime/use-local-workspace";
import { NewProductLink } from "../sales/sale-fields";
import { receiptImportAction } from "./receipt-import-link";
import { StockActionStrip } from "./stock-action-strip";
import { isStockAction, type StockAction } from "./stock-command-model";
import { StockCommandPanel } from "./stock-command-panel";
import {
  heldRowBalance,
  heldRowBusy,
  heldRowGone,
  heldRowFromServer,
  heldRowRead,
  heldRowSuperseded,
  keepsHeldRow,
  type StockHeldRow,
  stockHeldRow,
  useReadKeptEntry,
} from "./stock-held-row";
import {
  focusStockFilterAfterClear,
  StockFiltersBar,
  stockFilters,
} from "./stock-filters";
import {
  framedListState,
  readStockLinkFilters,
  readStockLinkSearch,
  readStockReturn,
  type StockAttentionLink,
  stockCostUnavailable,
  type StockFilters,
  type StockMoreView,
  type StockListState,
  type StockListView,
  type StockRow,
  stockCountText,
  stockCoverIds,
  stockListView,
  stockMoreView,
  stockReturnFilter,
  stockRows,
  STOCK_NO_VARIANTS_SUPPORT,
  STOCK_NO_VARIANTS_TITLE,
} from "./stock-list-model";
import { RowActions, triggerId } from "./stock-row-actions";
import { STOCK_ROW_CLASS, StockRowSkeleton } from "./stock-row-skeleton";
import { itemName, type StockTarget, stockTarget } from "./stock-target";
import { useStockAttention } from "./use-stock-attention";
import { readStockEntryRequest } from "./stock-entry-link";
import { useStockEntryLink } from "./use-stock-entry-link";
import { useStockList } from "./use-stock-list";
import {
  useLowFilterFollowsLimit,
  useStockThreshold,
} from "./use-stock-threshold";

interface OpenCommand {
  action: StockAction;
  /** Opened by the link from the sale: it stands above the list, whether or not the list holds the variant. */
  standalone: boolean;
  /** The panel the link of the sale opened: its success offers the way back to the sale. */
  fromSale?: boolean;
  /** The quantity the link from the sale asks the receive panel to open with. */
  quantity?: number;
  /** The balance as the row showed it when the panel opened. */
  target: StockTarget;
  /**
   * The variant as last read: the row the panel opened in, which may have to stay on the page, or what the link read.
   * The standalone panel is never drawn as a row; it takes from here only the cost that arrives later, and it writes
   * `busy` as the row's panel does.
   */
  held: StockHeldRow;
}

function withHeldRow(
  open: OpenCommand | null,
  change: (held: StockHeldRow) => StockHeldRow
): OpenCommand | null {
  if (open === null) {
    return open;
  }
  const held = change(open.held);
  return held === open.held ? open : { ...open, held };
}

/**
 * The open row when the list does not have it and the panel cannot leave the page. A panel with nothing to lose is not
 * drawn there, and must not leave the other rows off with no way to close it.
 */
function keptRow(
  open: OpenCommand | null,
  view: StockListView,
  asked: StockFilters,
  read: StockFilters | null
) {
  // the panel above the list is never drawn as a row, whatever it holds
  const held = open?.standalone ? undefined : open?.held;
  if (held === undefined) {
    return { gone: false, kept: null };
  }
  const listed =
    view.kind === "ready" &&
    view.rows.some((row) => row.id === held.entry.variantId);
  const kept = !listed && keepsHeldRow(held, asked, read) ? held : null;
  const gone =
    (!listed && kept === null) || heldRowSuperseded(held, asked, read);
  return { gone, kept };
}

/**
 * The variant of the link's panel when only a read by id can bring its cost: the panel opened without it and the list
 * the server answered with does not have the row.
 */
function linkedVariantToRead(
  open: OpenCommand | null,
  state: StockListState,
  offline: boolean
): string | null {
  const answered = !(offline || state.fromDevice) && state.status === "ready";
  if (
    !(
      answered &&
      open?.standalone &&
      open.target.costUnavailable &&
      open.held.costUnavailable
    )
  ) {
    return null;
  }
  const { variantId } = open.held.entry;
  return state.entries.some((entry) => entry.variantId === variantId)
    ? null
    : variantId;
}

/** For the link's panel the reader of the kept row gets no rows, so a later read of the list does not ask again. */
const NO_LIST_ENTRIES: StockListState["entries"] = [];

/** Whether a search or a filter leaves variants out: without one, a row the list lacks is on a later page or gone. */
function narrowed(read: StockFilters | null): boolean {
  return (
    read !== null &&
    (read.query.trim() !== "" || read.stock !== "all" || read.unknownCost)
  );
}

const KEPT_ROW_TEXT =
  "Fora da busca ou do filtro de agora. Continua aqui porque há um lançamento sem terminar.";

function EntryNotFoundNotice({ unavailable }: { unavailable: boolean }) {
  return (
    <ResultAlert className={REGISTRY_LIST_WIDTH} tone="warning">
      {unavailable
        ? "Não foi possível abrir este item. Procure o produto na lista e use Receber."
        : "Não achamos esse item no estoque. Procure o produto na lista e use Receber."}
    </ResultAlert>
  );
}

/** Said at the top of the screen while there is no connection. */
function OfflineStockNotice() {
  return (
    <div className={REGISTRY_LIST_WIDTH}>
      <OfflineNotice>
        Saldo do aparelho. Receber, contar e baixar vão quando a conexão voltar
        (veja{" "}
        <TextLink inline href="/attention">
          Pendências
        </TextLink>
        ). Custo médio só com conexão.
      </OfflineNotice>
    </div>
  );
}

interface StockItemProps {
  canOpenProduct: boolean;
  children: ReactNode;
  /** The list no longer brings this row: it is here for the open panel. */
  kept: boolean;
  keptNote: boolean;
  onOpen: (event: MouseEvent<HTMLButtonElement>) => void;
  otherPanelOpen: boolean;
  panelOpen: boolean;
  row: StockRow;
}

/**
 * "SKU <code>" is one box: a code that does not fit moves to the next line whole instead of breaking at its hyphen, and
 * only a code wider than the line itself breaks inside. The dot is drawn to the left of the box, out of the flow, so a
 * box that moved takes it past the clip of the line. The dot and the box share an atomic wrapper, which no engine splits
 * between two lines. The empty span holds the room " · " takes in running text (a space and a dot of Geist), which
 * `FactLine` (a fixed 0.75rem, one fact per flex item) does not keep.
 */
function VariantSupportLine({ row }: { row: StockRow }) {
  const { skuText, variantText } = row;
  if (!(variantText || skuText)) {
    return null;
  }
  return (
    <p
      className={cn(SUPPORT_CLASS, "overflow-hidden [overflow-wrap:anywhere]")}
    >
      {variantText}
      {skuText ? (
        <>
          {variantText ? (
            <>
              <span className="mr-[0.451em]" />{" "}
            </>
          ) : null}
          <span className="relative inline-block max-w-full">
            {variantText ? (
              <span className="absolute right-full whitespace-pre">· </span>
            ) : null}
            <span className="inline-block max-w-full">
              SKU <span className="font-mono">{skuText}</span>
            </span>
          </span>
        </>
      ) : null}
    </p>
  );
}

function StockItem({
  canOpenProduct,
  children,
  kept,
  keptNote,
  onOpen,
  otherPanelOpen,
  panelOpen,
  row,
}: StockItemProps) {
  const thumbs = useMediaThumbsEnabled();
  const rowLocked = panelOpen || otherPanelOpen;
  return (
    <ListBlock.Row
      className={STOCK_ROW_CLASS.row}
      data-open={panelOpen ? "" : undefined}
      data-stock-kept={kept ? "" : undefined}
      data-stock-row={row.id}
    >
      {keptNote ? (
        <p className={cn(SUPPORT_CLASS, "text-pretty")}>{KEPT_ROW_TEXT}</p>
      ) : null}
      {/* each row is its own grid: the actions column has the width of the widest group ("Dar entrada", "Informar custo", "Baixar": 18.4 rem), not the width of its own buttons, so Saldo and Custo médio start at the same x in every row; a row narrower than 48 rem (the side menu open on a tablet) stacks as on a phone, because the three columns would crush the name */}
      <div className={STOCK_ROW_CLASS.grid}>
        <div
          className={
            thumbs ? STOCK_ROW_CLASS.leadWithPhoto : STOCK_ROW_CLASS.lead
          }
        >
          {thumbs ? (
            <span className={STOCK_ROW_CLASS.photo}>
              <ProductThumbnail
                assetId={row.coverAssetId}
                name={row.productName}
                size={40}
              />
            </span>
          ) : null}
          <div className="min-w-0">
            <p
              className={cn(
                "flex flex-wrap items-center gap-x-2 gap-y-1",
                NAME_CLASS
              )}
            >
              {canOpenProduct && !rowLocked ? (
                <TextLink
                  aria-label={`${itemName(row, ", ")}. Abrir o produto`}
                  className="no-underline"
                  href={row.productHref}
                >
                  {row.productName}
                </TextLink>
              ) : (
                row.productName
              )}
              {row.archived ? (
                <Badge variant="secondary">Arquivado</Badge>
              ) : null}
            </p>
            <VariantSupportLine row={row} />
          </div>
        </div>
        <dl className={STOCK_ROW_CLASS.values}>
          <LabeledValue label="Saldo">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Figure
                className={cn(
                  "font-semibold text-value-md",
                  row.tone === "empty" && "text-warning"
                )}
              >
                {row.quantityText}
              </Figure>
              {row.tone === "empty" ? (
                <Badge variant="warning">Sem saldo</Badge>
              ) : null}
              {row.tone === "baixo" ? (
                <Badge variant="warning">Baixo</Badge>
              ) : null}
            </span>
          </LabeledValue>
          <LabeledValue label="Custo médio">
            <span
              className={cn(
                row.costUnknown &&
                  "border-warning/50 border-b border-dashed text-warning italic"
              )}
            >
              <MoneyText text={row.costText} />
            </span>
          </LabeledValue>
        </dl>
        <RowActions disabled={rowLocked} onOpen={onOpen} row={row} />
      </div>
      {children}
    </ListBlock.Row>
  );
}

const LIST_ERROR_ID = "stock-list-error";
/** The hint takes a line of its own under the field: "Filtrar" stays on the field's line (order 1) and the pills, after the hint (order 3), go below it; the DOM order, and so the focus order, does not change. */
const STOCK_HINT_CLASS =
  "order-2 basis-full [&~*]:order-3 [&~[data-slot=filter-add]]:order-1";

interface StockSearchBarProps {
  /** The list failed to load: the search and the filter wait for the retry, and name the alert as the reason. */
  disabled: boolean;
  filters: StockFilters;
  /** With no variant at all there is nothing to search or filter: the screen is the title and the empty state. */
  hidden: boolean;
  lowStockThreshold: LowStockThreshold;
  offline: boolean;
  onChange: (changes: Partial<StockFilters>) => void;
  onQuery: (query: string) => void;
}

function StockSearchBar({
  disabled,
  filters,
  hidden,
  lowStockThreshold,
  offline,
  onChange,
  onQuery,
}: StockSearchBarProps) {
  if (hidden) {
    return null;
  }
  return (
    <StockFiltersBar
      disabled={disabled}
      disabledReasonId={LIST_ERROR_ID}
      filters={filters}
      leading={
        <SearchField
          aria-describedby={disabled ? LIST_ERROR_ID : undefined}
          aria-disabled={disabled || undefined}
          className="min-w-0 flex-1 basis-[calc(100%-7rem)] md:max-w-sm"
          hintClassName={STOCK_HINT_CLASS}
          label="Buscar no estoque"
          maxLength={STOCK_QUERY_MAX}
          onValueChange={onQuery}
          placeholder="Produto, variante ou SKU"
          readOnly={disabled}
          value={filters.query}
        />
      }
      lowStockThreshold={lowStockThreshold}
      offline={offline}
      onChange={onChange}
    />
  );
}

/** Following the link would take away what the open panel holds. */
function offeredNewProductHref(
  view: StockListView,
  open: OpenCommand | null
): string | undefined {
  return view.kind === "empty" && !open?.held.busy
    ? view.newProductHref
    : undefined;
}

/** What the way out under a search or filter with no result needs from the screen. */
interface NoResultHandlers {
  /** The link to a new product leaves when the list is read again, maybe with the focus on it. */
  newProductFocus: Pick<
    ReturnType<typeof useFocusTitleWhenGone>,
    "onBlur" | "onFocus"
  >;
  /** `undefined` when the link is not offered. */
  newProductHref: string | undefined;
  onClearFilters: () => void;
}

function useStockRowSkeleton() {
  return <StockRowSkeleton thumbs={useMediaThumbsEnabled()} />;
}

/** What the list would say without the kept row, after it: the rest of a read in progress or with no result. */
function restOfKeptList(
  view: StockListView,
  handlers: NoResultHandlers,
  skeleton: ReactNode
) {
  if (view.kind === "loading") {
    return (
      <ListBlock.Row className="block">
        <p className="sr-only" role="status">
          Carregando…
        </p>
        {skeleton}
      </ListBlock.Row>
    );
  }
  if (view.kind !== "empty" || view.showCatalogLink) {
    return null;
  }
  return (
    <ListBlock.Row className="block py-6">
      <NoResultNotice action={noResultAction(view, handlers)}>
        {view.message}
      </NoResultNotice>
    </ListBlock.Row>
  );
}

/** "Carregar mais" goes in the frame, before the total; a page with no frame (nothing listed yet) keeps it below. */
function loadMoreSlots(visible: boolean, framed: boolean, button: ReactNode) {
  if (!visible) {
    return { inFrame: null, outside: null };
  }
  return framed
    ? { inFrame: <ListBlock.More>{button}</ListBlock.More>, outside: null }
    : { inFrame: null, outside: button };
}

const LIST_TITLE = "Saldos em estoque";

/** The first control of a row in DOM order: the link to the product, else the first command. */
const STOCK_ROW_CONTROL = "a[href], button:not(:disabled)";

/** The one way out under the sentence of a search or filter with no result: take the filters out, or register the product. */
function noResultAction(
  view: Extract<StockListView, { kind: "empty" }>,
  { newProductFocus, newProductHref, onClearFilters }: NoResultHandlers
) {
  if (view.clearFilters) {
    return (
      <Button onClick={onClearFilters} type="button" variant="outline">
        Limpar filtros
      </Button>
    );
  }
  return newProductHref ? (
    <NewProductLink
      href={newProductHref}
      onBlur={newProductFocus.onBlur}
      onFocus={newProductFocus.onFocus}
    />
  ) : null;
}

/** The sentence of a search or filter with no result, in the panel of the frame, with its way out; nothing for the other states. */
function frameNotice(view: StockListView, handlers: NoResultHandlers) {
  if (view.kind !== "empty") {
    return null;
  }
  return (
    <>
      <ListNoResult>{view.message}</ListNoResult>
      {noResultAction(view, handlers)}
    </>
  );
}

/** "Carregar mais", the retry of the refresh warning and the retry of the full-screen error never show together, and a re-read always passes through a loading render between them, so the hook sees one render with none. */
function hasFocusableControl(
  more: StockMoreView,
  fullScreenError: boolean
): boolean {
  return more.visible || more.refreshFailed || fullScreenError;
}

interface KeptStockRowInput {
  /** The rows of the list have no cost: no connection, or still the device's copy. */
  costUnavailable: boolean;
  /** The search and filters as the inputs show them; the list may still be read for others. */
  filters: StockFilters;
  local: LocalWorkspace | null;
  lowStockThreshold: LowStockThreshold;
  offline: boolean;
  open: OpenCommand | null;
  organizationId: string;
  setOpen: Dispatch<SetStateAction<OpenCommand | null>>;
  state: StockListState;
  view: StockListView;
}

/**
 * The rows of the screen: the ones the list has and, above them, the one kept for the open panel. It is the same
 * element by key in both places, so the panel is not mounted again and keeps what it holds.
 */
function useKeptStockRow({
  costUnavailable,
  filters,
  local,
  lowStockThreshold,
  offline,
  open,
  organizationId,
  setOpen,
  state,
  view,
}: KeptStockRowInput) {
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const costUnavailableRef = useRef(costUnavailable);
  costUnavailableRef.current = costUnavailable;
  const openEntry = state.entries.find(
    (entry) => entry.variantId === open?.held?.entry.variantId
  );
  useEffect(() => {
    if (openEntry) {
      setOpen((current) =>
        withHeldRow(current, (held) =>
          held.entry.variantId === openEntry.variantId
            ? heldRowRead(held, openEntry, costUnavailableRef.current)
            : held
        )
      );
    }
  }, [openEntry, setOpen]);
  const handleBusyChange = useCallback(
    (busy: boolean) => {
      const asked = filtersRef.current;
      setOpen((current) =>
        withHeldRow(current, (held) => heldRowBusy(held, busy, asked))
      );
    },
    [setOpen]
  );
  const { gone, kept } = keptRow(open, view, filters, state.readFilters);
  useEffect(() => {
    if (gone) {
      setOpen((current) => withHeldRow(current, heldRowGone));
    }
  }, [gone, setOpen]);
  const handleKeptRead = useCallback(
    (entry: InventoryBalanceEntryReadModel, readFromDevice: boolean) =>
      setOpen((current) =>
        withHeldRow(current, (held) =>
          held.entry.variantId === entry.variantId
            ? // the read of one variant carries no cover: the one the row had stays
              heldRowRead(held, { ...held.entry, ...entry }, readFromDevice)
            : held
        )
      ),
    [setOpen]
  );
  useReadKeptEntry({
    entries: state.entries,
    local,
    onRead: handleKeptRead,
    organizationId,
    status: state.status,
    variantId: kept?.entry.variantId ?? null,
  });
  useReadKeptEntry({
    entries: NO_LIST_ENTRIES,
    local: null,
    onRead: handleKeptRead,
    organizationId,
    status: "ready",
    variantId: linkedVariantToRead(open, state, offline),
  });
  const listedRows = view.kind === "ready" ? view.rows : [];
  const shownRows =
    kept === null
      ? listedRows
      : [
          ...stockRows(
            [kept.entry],
            offline || kept.costUnavailable,
            lowStockThreshold
          ),
          ...listedRows,
        ];
  // said only of a list that was read: while it loads or after it failed nothing is known about the search
  const keptNoteShown =
    kept?.busy === true &&
    narrowed(state.readFilters) &&
    (view.kind === "ready" || view.kind === "empty");
  return {
    framedState: kept === null ? framedListState(view) : "rows",
    handleBusyChange,
    kept,
    keptNoteShown,
    noVariantsAtAll:
      kept === null && view.kind === "empty" && view.showCatalogLink,
    panelMounted:
      open !== null &&
      (open.standalone ||
        shownRows.some((row) => row.id === open.target.variantId)),
    shownRows,
  };
}

const PERSON_ACTS = ["keydown", "pointerdown", "touchstart", "wheel"] as const;

/** Whether the person has scrolled, touched or typed since the screen opened. */
function useActedRef() {
  const acted = useRef(false);
  useEffect(() => {
    const act = () => {
      acted.current = true;
    };
    for (const type of PERSON_ACTS) {
      window.addEventListener(type, act, { capture: true, passive: true });
    }
    return () => {
      for (const type of PERSON_ACTS) {
        window.removeEventListener(type, act, { capture: true });
      }
    };
  }, []);
  return acted;
}

/** Keeps the choice when a link leaves the list (they are the only ways out of it) and puts the position back. */
function useStockReturn({
  filters,
  opening,
  ready,
  rememberOnLink,
  stripInPlace,
}: {
  filters: StockFilters;
  opening: ListOpening | null;
  /** The list was read. An empty answer counts: the position must not be applied later, over another search. */
  ready: boolean;
  rememberOnLink: ReturnType<typeof useListReturn>["rememberOnLink"];
  /** The strip is above the list: scrolled before it arrives, the browser moves the position by its height. */
  stripInPlace: boolean;
}) {
  // while the strip is awaited the person may already be elsewhere in the list: the old position would pull them away
  const acted = useActedRef();
  useScrollBackOnce(
    ready && stripInPlace && !acted.current,
    opening?.scrollY ?? 0
  );
  return useCallback(
    (event: MouseEvent<HTMLDivElement>) =>
      rememberOnLink(event, {
        filter: stockReturnFilter(filters),
        query: filters.query,
      }),
    [filters, rememberOnLink]
  );
}

/**
 * Current balance of every variant, with the three stock commands: receive,
 * count and write off. Balances change only through those commands.
 */
export function InventoryPage() {
  const { organizationId } = useCurrentOrganization();
  const { opening, rememberOnLink } = useListReturn(
    "inventory",
    organizationId
  );
  // only a step back to a list that was left waits, for the server to say who is signed in
  if (opening === undefined) {
    return <PageLoading />;
  }
  return <InventoryScreen opening={opening} rememberOnLink={rememberOnLink} />;
}

type InventoryScreenProps = Pick<
  ReturnType<typeof useListReturn>,
  "rememberOnLink"
> & { opening: ListOpening | null };

function InventoryScreen({ opening, rememberOnLink }: InventoryScreenProps) {
  const { organization, organizationId } = useCurrentOrganization();
  const workspace = useLocalWorkspace(organizationId);
  // Stock is read from the server whenever it is reachable; only without a
  // connection does the screen work from the device (and queue movements).
  const offlineWorkspace =
    workspace !== null && !workspace.online ? workspace : null;
  const offline = offlineWorkspace !== null;
  const threshold = useStockThreshold(organizationId, !offline);
  const { lowStockThreshold } = threshold;
  // `?filtro=sem-saldo` / `?filtro=sem-custo` / `?filtro=saldo-baixo` open the list already filtered
  // `?busca=` and `?arquivados=1` come from "Ver estoque" of a product: the search box opens with the name
  const [linkFilters] = useState(() => ({
    ...readStockLinkFilters(window.location.search, lowStockThreshold),
    ...readStockLinkSearch(window.location.search),
  }));
  // what was left in this entry of the history wins over the link that first opened it
  const [openingFilters] = useState(() =>
    opening === null ? linkFilters : readStockReturn(opening)
  );
  const canOpenProduct = stockProductLinks(organization.role).toProduct;
  const {
    applyBalance: applyListBalance,
    filters,
    listKey,
    loadMore,
    reload: reloadList,
    setFilters,
    state,
  } = useStockList(
    organizationId,
    offlineWorkspace,
    openingFilters,
    offline ? lowStockThreshold : null
  );
  useLowFilterFollowsLimit({
    filters,
    openedLow: opening !== null || linkFilters.stock === "low",
    setFilters,
    threshold,
  });
  const [attentionVersion, setAttentionVersion] = useState(0);
  const attention = useStockAttention(
    organizationId,
    !offline,
    attentionVersion,
    lowStockThreshold
  );
  const [open, setOpen] = useState<OpenCommand | null>(null);
  const applyBalance = useCallback(
    (balance: InventoryBalanceReadModel, updatedAt: string | null) => {
      applyListBalance(balance, updatedAt);
      setOpen((current) =>
        withHeldRow(current, (held) => heldRowBalance(held, balance, updatedAt))
      );
      setAttentionVersion((version) => version + 1);
    },
    [applyListBalance]
  );
  const reload = useCallback(() => {
    const read = reloadList();
    setAttentionVersion((version) => version + 1);
    return read;
  }, [reloadList]);
  // read in the first render: the hook below takes the parameters out of the address right after it
  const [entryFromSale] = useState(
    () => readStockEntryRequest(window.location.search)?.fromSale === true
  );
  const entryLink = useStockEntryLink(organizationId, offlineWorkspace);
  const offlineRef = useRef(offline);
  offlineRef.current = offline;
  useEffect(() => {
    if (entryLink.status === "found") {
      setOpen({
        action: "receive",
        fromSale: entryFromSale,
        held: stockHeldRow(entryLink.entry, offlineRef.current),
        quantity: entryLink.quantity,
        standalone: true,
        target: stockTarget(entryLink.entry, {
          costUnavailable: offlineRef.current,
        }),
      });
    }
  }, [entryFromSale, entryLink]);
  const today = useStoreToday(organization.timezone);
  const costUnavailable = stockCostUnavailable(state, offline);
  const view = stockListView(
    state,
    filters,
    costUnavailable,
    lowStockThreshold
  );
  const {
    framedState,
    handleBusyChange,
    kept,
    keptNoteShown,
    noVariantsAtAll,
    panelMounted,
    shownRows,
  } = useKeptStockRow({
    costUnavailable,
    filters,
    local: offlineWorkspace,
    lowStockThreshold,
    offline,
    open,
    organizationId,
    setOpen,
    state,
    view,
  });
  const more = stockMoreView(state, listKey);
  const listFailed = view.kind === "error";
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(
    hasFocusableControl(more, listFailed)
  );
  const attentionShown = (id: StockAttentionLink["id"]) =>
    !(listFailed || attention.unavailable) &&
    attention.links.some((link) => link.id === id);
  const attentionFocus = {
    "unknown-cost": useFocusTitleWhenGone<HTMLHeadingElement>(
      attentionShown("unknown-cost"),
      focus.title
    ),
    "low-stock": useFocusTitleWhenGone<HTMLHeadingElement>(
      attentionShown("low-stock"),
      focus.title
    ),
    "without-stock": useFocusTitleWhenGone<HTMLHeadingElement>(
      attentionShown("without-stock"),
      focus.title
    ),
  };
  const newProductHref = offeredNewProductHref(view, open);
  const newProductFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    newProductHref !== undefined,
    focus.title
  );
  // clearing the filters of a store with no active variant takes "Filtrar" away with the whole bar
  const clearFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    !noVariantsAtAll,
    focus.title
  );
  const moreFocus = useLoadMoreFocus({
    controlSelector: STOCK_ROW_CONTROL,
    failed: more.error !== null,
    loading: more.busy,
    pageFocus: focus,
    rowCount: view.kind === "ready" ? view.rows.length : 0,
    // the kept row is above the others and is not one of the pages read
    rowSelector: "[data-stock-row]:not([data-stock-kept])",
  });
  const handleLoadMore = useCallback(() => {
    if (!more.busy) {
      loadMore();
    }
  }, [loadMore, more.busy]);
  const coverIds = useMemo(() => stockCoverIds(state.entries), [state.entries]);
  useThumbnailSequence(coverIds);
  const rowSkeleton = useStockRowSkeleton();
  const countText = (() => {
    if (state.status !== "ready") {
      return null;
    }
    return more.refreshing && !offline
      ? LIST_REFRESHING_TEXT
      : stockCountText(state, filters, costUnavailable);
  })();

  const handleQuery = useCallback(
    (query: string) => setFilters({ query }),
    [setFilters]
  );
  const handleClearFilters = useCallback(() => {
    // no rule is every pill taken out; the search is not one of them
    setFilters(stockFilters([]));
    clearFocus.onFocus();
    focusStockFilterAfterClear();
  }, [clearFocus.onFocus, setFilters]);
  const handleOpen = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      const { stockAction, variantId } = event.currentTarget.dataset;
      if (!isStockAction(stockAction) || state.status !== "ready") {
        return;
      }
      const entry = state.entries.find((item) => item.variantId === variantId);
      if (!entry) {
        return;
      }
      setOpen({
        action: stockAction,
        held: stockHeldRow(entry, costUnavailable),
        standalone: false,
        target: stockTarget(entry, { costUnavailable }),
      });
    },
    [costUnavailable, state]
  );
  const handleClose = useCallback(() => {
    const current = open;
    setOpen(null);
    if (current) {
      // the variant of the link may not be in the list: the focus then goes to the content
      focusLater(() =>
        (
          document.getElementById(
            triggerId(current.target.variantId, current.action)
          ) ?? document.getElementById("conteudo")
        )?.focus()
      );
    }
  }, [open]);
  const handleInformCost = useCallback((target: StockTarget) => {
    setOpen((current) =>
      current === null ? current : { ...current, action: "cost", target }
    );
  }, []);
  const handleReload = useCallback(() => {
    reload().catch(() => undefined);
  }, [reload]);
  const handleLeaveByLink = useStockReturn({
    filters,
    opening,
    ready: state.status === "ready",
    rememberOnLink,
    stripInPlace: offline || attention.answered === true,
  });
  const handleAttentionLink = useCallback(
    (event: MouseEvent<HTMLAnchorElement>, link: StockAttentionLink) => {
      if (!isPlainClick(event)) {
        return;
      }
      event.preventDefault();
      // the number counts active products with no search: the list opens on the same ground
      setFilters({
        ...readStockLinkFilters(
          new URL(link.href, window.location.origin).search,
          lowStockThreshold
        ),
        includeArchived: false,
        query: "",
      });
    },
    [lowStockThreshold, setFilters]
  );

  const noResultHandlers: NoResultHandlers = {
    newProductFocus,
    newProductHref,
    onClearFilters: handleClearFilters,
  };
  const loadMoreButton = (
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
  );
  const moreSlots = loadMoreSlots(
    more.visible,
    framedState !== null,
    loadMoreButton
  );
  return (
    <div
      className="grid gap-4"
      onClickCapture={handleLeaveByLink}
      ref={moreFocus.root}
    >
      <header className="grid gap-1">
        <TitleLine
          action={receiptImportAction(
            noVariantsAtAll,
            organization.role,
            offline
          )}
          className={REGISTRY_LIST_WIDTH}
          refresh={<RefreshButton onClick={handleReload} />}
        >
          <ScreenTitle
            help={
              <HelpTip about="Estoque">
                Receber, contar e baixar mudam o saldo aqui. Venda e devolução
                mudam sozinhas.
              </HelpTip>
            }
            ref={focus.title}
            tabIndex={-1}
          >
            Estoque
          </ScreenTitle>
        </TitleLine>
      </header>

      <StockActionStrip
        focus={attentionFocus}
        links={attention.links}
        listFailed={listFailed}
        onApply={handleAttentionLink}
        unavailable={attention.unavailable}
      />

      {offline ? <OfflineStockNotice /> : null}
      {entryLink.status === "missing" || entryLink.status === "unavailable" ? (
        <EntryNotFoundNotice unavailable={entryLink.status === "unavailable"} />
      ) : null}

      <StockSearchBar
        disabled={listFailed}
        filters={filters}
        hidden={noVariantsAtAll}
        lowStockThreshold={lowStockThreshold}
        offline={offline}
        onChange={setFilters}
        onQuery={handleQuery}
      />

      {open?.standalone ? (
        <Block className={REGISTRY_LIST_WIDTH} variant="plain">
          <StockCommandPanel
            action={open.action}
            fromSale={open.fromSale}
            key={`${open.target.variantId}-${open.action}`}
            local={offlineWorkspace ?? undefined}
            onBalance={applyBalance}
            onBusyChange={handleBusyChange}
            onClose={handleClose}
            onInformCost={handleInformCost}
            onReloadList={reload}
            organizationId={organizationId}
            requestedQuantity={open.quantity}
            serverEntry={heldRowFromServer(open.held, offline)}
            standalone
            target={open.target}
            today={today}
          />
        </Block>
      ) : null}

      {more.refreshFailed ? (
        <ReadErrorNotice
          message={LIST_REFRESH_FAILED_TEXT}
          onBlur={focus.onBlur}
          onFocus={focus.onFocus}
          onRetry={handleReload}
          tone="warning"
        />
      ) : null}
      {view.kind === "error" ? (
        <ReadErrorNotice
          message={view.message}
          messageId={LIST_ERROR_ID}
          onBlur={focus.onBlur}
          onFocus={focus.onFocus}
          onRetry={handleReload}
        />
      ) : null}
      {noVariantsAtAll ? (
        <EmptyState
          afterRead
          icon={PackageIcon}
          support={STOCK_NO_VARIANTS_SUPPORT}
          title={STOCK_NO_VARIANTS_TITLE}
        >
          <LinkButton href="/products" variant="outline">
            Ir para Produtos
          </LinkButton>
        </EmptyState>
      ) : null}
      {framedState === null ? null : (
        <ListBlock
          className={REGISTRY_LIST_WIDTH}
          count={countText ?? ""}
          emptyNotice={frameNotice(view, noResultHandlers)}
          skeleton={rowSkeleton}
          state={framedState}
          title={LIST_TITLE}
        >
          {shownRows.map((row) => (
            <StockItem
              canOpenProduct={canOpenProduct}
              kept={row.id === kept?.entry.variantId}
              keptNote={keptNoteShown && row.id === kept?.entry.variantId}
              key={row.id}
              onOpen={handleOpen}
              otherPanelOpen={
                panelMounted &&
                open !== null &&
                (open.standalone || open.target.variantId !== row.id)
              }
              panelOpen={
                open?.standalone === false && open.target.variantId === row.id
              }
              row={row}
            >
              {open?.standalone === false &&
              open.target.variantId === row.id ? (
                <StockCommandPanel
                  action={open.action}
                  key={`${open.target.variantId}-${open.action}`}
                  local={offlineWorkspace ?? undefined}
                  onBalance={applyBalance}
                  onBusyChange={handleBusyChange}
                  onClose={handleClose}
                  onInformCost={handleInformCost}
                  onReloadList={reload}
                  organizationId={organizationId}
                  serverEntry={heldRowFromServer(open.held, offline)}
                  target={open.target}
                  today={today}
                />
              ) : null}
            </StockItem>
          ))}
          {kept === null
            ? null
            : restOfKeptList(view, noResultHandlers, rowSkeleton)}
          {moreSlots.inFrame}
        </ListBlock>
      )}
      {moreSlots.outside}

      {more.error ? (
        <ResultAlert className={REGISTRY_LIST_WIDTH} tone="error">
          {more.error}
        </ResultAlert>
      ) : null}
    </div>
  );
}
