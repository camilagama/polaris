import type { ProductReadModel } from "@polaris/contracts";
import { MAX_PRODUCT_NAME_LENGTH } from "@polaris/domain/catalog/product";
import {
  type ComponentType,
  type FormEvent,
  type MouseEvent,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { SegmentedFilter } from "@/ui/segmented-filter";
import { OfflineNotice } from "../app-shell/offline-notice";
import { PageLoading } from "../app-shell/page-loading";
import { useTabActive } from "../app-shell/screen-title";
import { useCurrentOrganization } from "../lib/current-organization";
import { browserConnection } from "../lib/browser-connection";
import { calendarDayInTimezone } from "../lib/dates";
import { focusLater } from "../lib/focus";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { orpcClient } from "../lib/orpc";
import { keepForReturn, takeKept } from "../lib/kept-for-return";
import { isDirectWriteInDoubt } from "../lib/rpc-error";
import { useListReturn, useScrollBackOnce } from "../lib/list-return";
import { ListLeaveScope } from "../lib/list-return-leave";
import type { ListOpening } from "../lib/list-return-storage";
import { useHoldSwap } from "../lib/unsent-work";
import { useLocalWorkspace } from "../offline/runtime/use-local-workspace";
import {
  LimitHelp,
  LimitLeaveScope,
  FreeableLineScope,
  type FreeableLine,
  NearLimitNotice,
  ViewArchivedScope,
  useLimitHelp,
  useNearLimit,
} from "../subscription/limit-help";
import { isLimitReached } from "../subscription/limit-help-model";
import {
  type ProductsTitle,
  type ProductsTitleAction,
  ProductsTitleContext,
} from "./products-title";
import {
  createProduct,
  keepLocalRow,
  type NewProductIds,
  newProductIds,
  type Workspace,
} from "./product-commands";
import { ProductDeleteDialog } from "./product-delete-dialog";
import {
  ProductDialog,
  type ProductTab,
  type UnsentTab,
} from "./product-dialog";
import {
  type EditBase,
  editBaseOf,
  type OwnWrite,
  OwnWriteScope,
  useEditVersion,
} from "./product-edit-version";
import type { ProductImportDialogProps } from "./product-import/product-import-dialog";
import type { ImportMode } from "./stock-receipt-import/receipt-import-model";
import {
  type FieldKeeper,
  type KeptFields,
  KeptFieldsScope,
  type KeptVariants,
  keptWithConfiguration,
  keptWithFields,
  keptWithoutField,
  type VariantFieldName,
} from "./kept-variant-fields";
import {
  isCategoryUnavailable,
  isProductAlreadyCreated,
  PRODUCT_CHANGED_ASK_REFRESH,
  PRODUCT_LIMIT_REACHED,
  productErrorClaimsReread,
  productErrorMessage,
} from "./product-errors";
import {
  emptyDraft,
  isProductDraftChanged,
  type ProductDraft,
  productDraftOf,
} from "./product-form";
import {
  PRODUCT_LIST_TITLE_ID,
  ProductList,
  type ProductListStatus,
} from "./product-list";
import { validateOpening } from "./product-opening-model";
import { filterProducts } from "./product-search-model";
import { type NoteSend, SendNoteScope } from "./product-variant-parts";
import type { VariantConfigurationDraft } from "./product-variants-model";
import {
  type ProductLinkFailure,
  productStockHref,
} from "./products-link-model";
import {
  LoadErrorNotice,
  OFFLINE_NOTICE_ID,
  editNotice,
  importedNotice,
  leftListNotice,
  PRODUCT_STATUS_OPTIONS,
  ProductSearch,
  ProductsHeader,
  type RowAction,
  rowRefusal,
} from "./products-page-parts";
import { shownListCount } from "./list-page-model";
import {
  LoadMoreButton,
  REGISTRY_LIST_WIDTH,
  useListPage,
} from "./screen-parts";
import { useProductDelete } from "./use-product-delete";
import { useProductsData } from "./use-products-data";
import { useProductsLink } from "./use-products-link";
import { dialogEntries } from "@/ui/dialog-history";
import { ResultNotice } from "@/ui/result-notice";
import { useFeedbackFocus } from "@/ui/use-feedback-focus";
import { useDropRestoredUndo } from "../lib/use-drop-restored-undo";
import { useLazyDialog } from "@/ui/use-lazy-dialog";

/** The product as saved: the list's, or the newer one the save of the data brought while the dialog stays open. */
function newestOf(
  listed: ProductReadModel,
  saved: ProductReadModel | null
): ProductReadModel {
  return saved?.id === listed.id && saved.version > listed.version
    ? saved
    : listed;
}

/**
 * Creates the product of the draft with its opening stock, and says what was done; `null` when the draft does not
 * read (the dialog checked the fields before it sent: the same check gives what to send).
 */
async function createFromDraft(
  workspace: Parameters<typeof createProduct>[0],
  organizationId: string,
  draft: ProductDraft,
  options: Parameters<typeof createProduct>[3]
): Promise<string | null> {
  const opening = validateOpening(draft).value;
  if (!opening) {
    return null;
  }
  return await createProduct(
    workspace,
    organizationId,
    {
      categoryId: draft.categoryId || null,
      description: draft.description.trim() || null,
      initialStock: opening.initialStock,
      listPrice: opening.listPrice,
      name: draft.name,
    },
    options
  );
}

const PRODUCT_NOUN = ["produto", "produtos"] as const;

/** The count beside the title of the list: empty while it loads, fails or finds nothing. */
function countText(
  listIsShown: boolean,
  found: number,
  total: number,
  query: string
): string {
  return shownListCount(listIsShown, found, total, query, PRODUCT_NOUN) ?? "";
}

/**
 * An action's error comes first; the failed read of the address's product is said only once the list is shown, so
 * a server that is out says it once (the list's alert, which also reads the product again).
 */
function linkFeedbackError(
  error: string | null,
  failure: ProductLinkFailure | null,
  listIsShown: boolean,
  retry: () => void
): {
  fromLink: boolean;
  message: string | null;
  onRetry: (() => void) | undefined;
} {
  if (error === null && failure && listIsShown) {
    return {
      fromLink: true,
      message: failure.message,
      onRetry: failure.retryable ? retry : undefined,
    };
  }
  return { fromLink: false, message: error, onRetry: undefined };
}

/** A "Tentar novamente" is on screen: the list's own, or the address's (hidden while the dialog covers it). */
function isRetryShown(
  loadError: string | null,
  dialogShown: boolean,
  linkRetry: (() => void) | undefined
): boolean {
  return loadError !== null || (!dialogShown && linkRetry !== undefined);
}

/** The configuration typed and kept for a product, if it is of the product the dialog shows. */
function keptConfigurationOf(
  kept: KeptVariants | null,
  productId: string | null
): VariantConfigurationDraft | null {
  return kept !== null && kept.productId === productId
    ? kept.configuration
    : null;
}

const NO_KEPT_FIELDS: KeptFields = {};

/** What is kept, unless it is of this product (the one just deleted): another product's stays. */
function unlessOf<Kept extends { productId: string }>(
  kept: Kept | null,
  productId: string
): Kept | null {
  return kept?.productId === productId ? null : kept;
}

/** The archives and restores of the rows and the open form's send can be on the way together: each ends only its own. */
function useInFlight() {
  const [rowActions, setRowActions] = useState<readonly string[]>([]);
  const [saving, setSaving] = useState<"create" | "update" | null>(null);
  const startRowAction = useCallback((command: string) => {
    setRowActions((commands) => [...commands, command]);
  }, []);
  const endRowAction = useCallback((command: string) => {
    setRowActions((commands) => commands.filter((each) => each !== command));
  }, []);
  const isSaving = saving !== null;
  return {
    endRowAction,
    isActing: isSaving || rowActions.length > 0,
    isSaving,
    pendingAction: rowActions.join(" ") || null,
    saving,
    setSaving,
    startRowAction,
  };
}

/** What the rows answered under the product's window: it is what stays on the page when the person closes it. */
interface RowAnswers {
  error: string | null;
  notice: string | null;
  undo: ProductReadModel | null;
}

const NO_ROW_ANSWERS: RowAnswers = { error: null, notice: null, undo: null };

/** A window of the page is on screen. The import counts once drawn: while its code downloads there is none. */
function isWindowShown({
  deleteTarget,
  importDialog,
  importOpen,
  productShown,
}: {
  deleteTarget: ProductReadModel | null;
  importDialog: ComponentType<ProductImportDialogProps> | null;
  importOpen: boolean;
  productShown: boolean;
}): boolean {
  return (
    productShown ||
    deleteTarget !== null ||
    (importOpen && importDialog !== null)
  );
}

/** The rows also leave for the skeleton of a reread; during an action the focus is headed to the notice. */
function useRowsFocus(listIsShown: boolean, isActing: boolean) {
  return useFocusTitleWhenGone<HTMLHeadingElement>(listIsShown || isActing);
}

/** The data a new product's form starts with when the search opened it: the searched text is its name. */
function draftFromSearch(typed: string): ProductDraft {
  const name = typed.trim().slice(0, MAX_PRODUCT_NAME_LENGTH).trim();
  return { ...emptyDraft, name };
}

/** Typed in a new product's form: neither what it opened with (the searched name is not the person's) nor nothing. */
function isNewDraftTyped(draft: ProductDraft, start: ProductDraft): boolean {
  return (
    isProductDraftChanged(draft, start) &&
    isProductDraftChanged(draft, emptyDraft)
  );
}

/**
 * The link of the notice of a product just created, and of no other sentence: it leaves with that one. Without the
 * header's button (on "Arquivados") there is no link either.
 */
function createAnotherAction(
  notice: string | null,
  createdNotice: string | null,
  status: ProductListStatus,
  onClick: () => void
) {
  return notice === createdNotice && status === "active"
    ? { label: "Cadastrar outro", onClick }
    : undefined;
}

/** A new product's form is on screen with something typed in it. */
function isTypedNewOnScreen(
  dialogOpen: boolean,
  dialogProductId: string | null,
  draft: ProductDraft,
  start: ProductDraft
): boolean {
  return (
    dialogOpen && dialogProductId === null && isNewDraftTyped(draft, start)
  );
}

/** The search stays only if it finds the product just made, which has one variant with no SKU and no values. */
function queryThatFinds(query: string, name: string): string {
  const made = { name, variants: [{ listPrice: null, sku: null, values: [] }] };
  return filterProducts([made], query).length > 0 ? query : "";
}

/** What the page keeps counts too: the sections only report it after the variants are read. */
function keepsDialogOpen(
  unsent: readonly UnsentTab[],
  kept: KeptVariants | null,
  productId: string
): boolean {
  return unsent.length > 0 || kept?.productId === productId;
}

/**
 * Variants kept for a product still in the list. The product of the open dialog that left it is told apart in
 * `holdsUnsentProductWork`: variants typed for it were not sent.
 */
function isKeptFor(
  kept: KeptVariants | null,
  products: ProductReadModel[]
): boolean {
  return (
    kept !== null && products.some((product) => product.id === kept.productId)
  );
}

/** The product of the dialog as the list showed it last, to say what became of it once it is gone. */
interface LastShown {
  draft: ProductDraft;
  id: string;
  name: string;
}

function leftListMessage(
  last: LastShown | null,
  productId: string,
  draft: ProductDraft,
  variantsDraft: KeptVariants | null,
  unsentInTabs: boolean
): string {
  const shown = last?.id === productId ? last : null;
  return leftListNotice(
    shown?.name ?? null,
    (shown !== null && isProductDraftChanged(draft, shown.draft)) ||
      variantsDraft?.productId === productId ||
      unsentInTabs
  );
}

/** What Esc, "Fechar" or the step back left typed in a new product's form, with the names its sends go with. */
interface KeptNew {
  draft: ProductDraft;
  names: NewProductIds | null;
  start: ProductDraft;
}

/** What was left typed in the data of a product that exists: one slot, apart from the new product's. */
interface KeptEdit {
  /** What the draft was typed over: it comes back with it. */
  base: EditBase | null;
  /** `null` for a product that left the list with nothing of its data to send: the slot only answers for its variants. */
  draft: ProductDraft | null;
  productId: string;
}

/**
 * Typed in a product's data and not sent: against the product as the list has it, or, once it left the list, against
 * what it showed last. With neither (back from another screen, the list still unread) the draft counts.
 */
function isEditUnsent(
  draft: ProductDraft,
  listed: ProductReadModel | undefined,
  last: LastShown | null
): boolean {
  const saved = listed ? productDraftOf(listed) : last?.draft;
  return saved === undefined || isProductDraftChanged(draft, saved);
}

interface UnsentProductWorkInput {
  dialogOpen: boolean;
  dialogProductId: string | null;
  draft: ProductDraft;
  keptEdit: KeptEdit | null;
  keptNew: KeptNew | null;
  lastShown: LastShown | null;
  products: ProductReadModel[];
  savedProduct: ProductReadModel | null;
  start: ProductDraft;
  variantsDraft: KeptVariants | null;
}

/**
 * Typed and not sent, in the form of the open dialog or in one of the two slots. `lastShown` is set by the same
 * render's `useLeftListNotice`, so it is current here.
 */
function holdsUnsentProductWork({
  dialogOpen,
  dialogProductId,
  draft,
  keptEdit,
  keptNew,
  lastShown,
  products,
  savedProduct,
  start,
  variantsDraft,
}: UnsentProductWorkInput): boolean {
  const newTyped =
    keptNew !== null ||
    isTypedNewOnScreen(dialogOpen, dialogProductId, draft, start);
  const edit =
    dialogOpen && dialogProductId !== null
      ? { draft, productId: dialogProductId }
      : keptEdit;
  if (newTyped || isKeptFor(variantsDraft, products)) {
    return true;
  }
  if (edit === null) {
    return false;
  }
  const listed = products.find((product) => product.id === edit.productId);
  const last = lastShown?.id === edit.productId ? lastShown : null;
  return (
    (edit.draft !== null &&
      isEditUnsent(
        edit.draft,
        listed && newestOf(listed, savedProduct),
        last
      )) ||
    // variants typed for a product that left the list were not sent
    variantsDraft?.productId === edit.productId
  );
}

interface LeftListNoticeInput {
  dialogOpen: boolean;
  dialogProduct: ProductReadModel | null;
  dialogProductId: string | null;
  dialogShown: boolean;
  draft: ProductDraft;
  lastShownRef: RefObject<LastShown | null>;
  onLeft: (productId: string, draft: ProductDraft, message: string) => void;
  unsentTabsRef: RefObject<UnsentTab[]>;
  variantsDraft: KeptVariants | null;
}

/**
 * The product left the list while its dialog was open (archived on another device and synced): the dialog closes and
 * the page says so, instead of the dialog turning into a new product. An address waiting for its product is not this,
 * and neither is a product with the send of its data on the way (`useRowKeptWhileSending`).
 */
function useLeftListNotice({
  dialogOpen,
  dialogProduct,
  dialogProductId,
  dialogShown,
  draft,
  lastShownRef,
  onLeft,
  unsentTabsRef,
  variantsDraft,
}: LeftListNoticeInput) {
  // whose form was on screen: a new product's form giving way to the address's product, not listed yet, left no list
  const shownId = useRef<string | null>(null);
  const unsentWhenLeft = useRef(false);
  // the dialog empties the tabs list as it unmounts, in a passive cleanup that runs before the effect below: the
  // layout phase of the commit that hides the dialog still sees what the tabs held
  useLayoutEffect(() => {
    if (!dialogShown) {
      unsentWhenLeft.current = unsentTabsRef.current.length > 0;
    }
  }, [dialogShown, unsentTabsRef]);
  if (dialogShown && dialogProduct) {
    lastShownRef.current = {
      draft: productDraftOf(dialogProduct),
      id: dialogProduct.id,
      name: dialogProduct.name,
    };
  }
  useEffect(() => {
    if (dialogShown) {
      shownId.current = dialogProductId;
      return;
    }
    if (
      dialogOpen &&
      dialogProductId !== null &&
      shownId.current === dialogProductId
    ) {
      onLeft(
        dialogProductId,
        draft,
        leftListMessage(
          lastShownRef.current,
          dialogProductId,
          draft,
          variantsDraft,
          unsentWhenLeft.current
        )
      );
    }
    shownId.current = null;
  }, [
    dialogOpen,
    dialogProductId,
    dialogShown,
    draft,
    lastShownRef,
    onLeft,
    variantsDraft,
  ]);
}

/** A send of a product that got no answer: of its data, of its SKUs or of its prices. */
interface UnansweredSend {
  /** What was said of it; `null` once a section had a later refusal, or once the dialog was opened again. */
  message: string | null;
  productId: string;
  send: "data" | VariantFieldName;
}

/** The marks left once a send is answered: one per product and kind of send. */
function withoutSend(
  marks: readonly UnansweredSend[],
  productId: string,
  send: UnansweredSend["send"]
): readonly UnansweredSend[] {
  return marks.filter(
    (mark) => mark.productId !== productId || mark.send !== send
  );
}

/** The newest mark goes last. */
function withUnanswered(
  marks: readonly UnansweredSend[],
  next: UnansweredSend
): readonly UnansweredSend[] {
  return [...withoutSend(marks, next.productId, next.send), next];
}

/** The marks to remember after a failed save of the data: with this one, when it got no answer. */
function unansweredAfter(
  before: readonly UnansweredSend[],
  cause: unknown,
  sent: EditBase | null,
  message: string
): readonly UnansweredSend[] {
  return sent !== null && isDirectWriteInDoubt(cause)
    ? withUnanswered(before, { message, productId: sent.id, send: "data" })
    : before;
}

/**
 * The error left on the page once the product is gone: the one on screen when it is of a send with no answer, else what
 * a section said of its own, which left the page with the dialog.
 */
function errorOfUnanswered(
  marks: readonly UnansweredSend[],
  shown: string | null
): string | null {
  if (shown !== null && marks.some((mark) => mark.message === shown)) {
    return shown;
  }
  const said = marks.filter(
    (mark) => mark.send !== "data" && mark.message !== null
  );
  return said.at(-1)?.message ?? null;
}

/**
 * What the page kept when the app took the person to another screen with no load ("Conhecer o Pro"): the drafts closed
 * as by Esc, and the variants typed, back on "voltar" (corte 1.6, AC-7).
 */
interface ProductsReturn {
  keptEdit: KeptEdit | null;
  /** Comes back with the drafts, so a change of tab after "voltar" drops the same ones as before it. */
  keptList: KeptList | null;
  keptNew: KeptNew | null;
  /** What this window wrote, for the drafts that come back. */
  ownWrites: readonly OwnWrite[];
  /** Comes back with the drafts: what they were sent from is still of unknown fate. */
  unanswered: readonly UnansweredSend[];
  variantsDraft: KeptVariants | null;
}

/**
 * Reads the list again after a refusal and brings the server's news; true only when both finished. With the local copy
 * the rows are read at once and the sync follows (its end bumps the data version, which reads them again); without it,
 * the read of the server's list is the one that can fail.
 */
function rereadList(
  workspace: Workspace,
  refresh: () => Promise<boolean>
): Promise<boolean> {
  if (!workspace) {
    return refresh();
  }
  refresh();
  return workspace.runtime.syncNow().then(
    () => true,
    () => false
  );
}

const returnKey = (organizationId: string) => `products:${organizationId}`;

const NOTHING_KEPT: ProductsReturn = {
  keptEdit: null,
  keptList: null,
  keptNew: null,
  ownWrites: [],
  unanswered: [],
  variantsDraft: null,
};

/** What the page keeps when it leaves the tree: only drafts kept by Esc, or variants typed. */
function toKeep(state: ProductsReturn): ProductsReturn | null {
  const {
    keptList: _list,
    ownWrites: _writes,
    unanswered: _unanswered,
    ...drafts
  } = state;
  return Object.values(drafts).every((kept) => kept === null) ? null : state;
}

const keepChoice = () => undefined;

function archivedOfAddress(restored: boolean, show: () => void): () => void {
  return restored ? keepChoice : show;
}

const IMPORT_NEEDS_CONNECTION = "Importar planilha precisa de conexão.";

/** Said when the chunk of the import could not be downloaded (a deploy since the page loaded, or the network). */
const IMPORT_LOAD_FAILED =
  "Não foi possível abrir a importação. Recarregue a página e tente novamente.";

/**
 * The import of a spreadsheet (corte 2.5): its code and the reading of the CSV are a chunk of their own, downloaded the
 * first time the person opens it and kept out of the precache (there is no import offline, `pwa/service-worker-plugin.ts`).
 */
function useImportDialog(onLoadFailed: () => void) {
  return useLazyDialog<ProductImportDialogProps>(
    () =>
      import("./product-import/product-import-dialog").then(
        (module) => module.ProductImportDialog
      ),
    onLoadFailed
  );
}

/**
 * The dialog of the import once its chunk arrived. "Conhecer o Pro" inside it closes it before the Assinatura opens; the
 * file read lives in this page only, so it does not come back on "voltar" (a new file is read again).
 */
function ImportDialogSlot({
  Dialog,
  ...props
}: ProductImportDialogProps & {
  Dialog: ComponentType<ProductImportDialogProps> | null;
}) {
  return Dialog ? (
    <LimitLeaveScope value={props.onClose}>
      <Dialog {...props} />
    </LimitLeaveScope>
  ) : null;
}

/** A new product refused because of its category: the category takes the focus, not the alert. */
function isCategoryRefusal(
  cause: unknown,
  action: "create" | "update"
): boolean {
  return action === "create" && isCategoryUnavailable(cause);
}

interface KeptList {
  productId: string;
  status: ProductListStatus;
}

/** A draft kept by Esc stays while the list it was kept from is the one on screen. */
function keptStaysOn(
  list: KeptList | null,
  productId: string,
  next: ProductListStatus
): boolean {
  return list?.productId === productId && list.status === next;
}

/**
 * The popup also leaves the screen while the open dialog waits for the address's product to be listed: it is still to
 * open, so nothing of it is emptied then.
 */
function useUnlessAwaitingProduct(
  dialogOpen: boolean,
  dialogShown: boolean,
  onClosed: () => void
): () => void {
  const awaits = useRef<boolean>(false);
  awaits.current = dialogOpen && !dialogShown;
  return useCallback(() => {
    if (!awaits.current) {
      onClosed();
    }
  }, [onClosed]);
}

/**
 * The list's row of the product of the dialog. While the send of its data is on the way, a list read again without it
 * does not take it from the dialog: what becomes of the form is decided by the answer. No other product opens under
 * that answer: the dialog is modal, and the address's product is ignored while saving.
 */
function useRowKeptWhileSending(
  listed: ProductReadModel | undefined,
  productId: string | null,
  isSending: boolean
): ProductReadModel | undefined {
  const last = useRef<ProductReadModel | null>(null);
  if (listed) {
    last.current = listed;
  }
  if (listed || !isSending) {
    return listed;
  }
  return last.current?.id === productId ? last.current : undefined;
}

/** The two buttons of the title: above the tabs when the page is one of them, on the page's own title line when alone. */
function useTitleButtons() {
  const title = useContext(ProductsTitleContext);
  const [askedByTitle] = useState(() => title?.isWaiting() ?? false);
  const ownNewButtonRef = useRef<HTMLButtonElement>(null);
  const ownImportButtonRef = useRef<HTMLButtonElement>(null);
  return {
    askedByTitle,
    importButtonRef: title?.importButtonRef ?? ownImportButtonRef,
    newButtonRef: title?.newButtonRef ?? ownNewButtonRef,
    title,
  };
}

/**
 * Inside the tabs: does what the buttons above them ask, and tells them the list on screen (Arquivados has no button) and
 * the import on its way.
 */
function useTitleActions(
  title: ProductsTitle | null,
  onAction: (action: ProductsTitleAction) => void,
  loadingImport: boolean,
  status: ProductListStatus
): void {
  const latest = useRef(onAction);
  latest.current = onAction;
  useEffect(() => title?.connect((action) => latest.current(action)), [title]);
  // before the paint: the buttons and the list change together
  useLayoutEffect(
    () => title?.report({ loadingImport, status }),
    [loadingImport, status, title]
  );
  // out of the screen it shows no list: when it is drawn again it says which one it opened on
  useLayoutEffect(
    () => () => title?.report({ loadingImport: false, status: "active" }),
    [title]
  );
}

/** Already in "Arquivados" the second line has no link to it. */
const FREEABLE_LINE: Record<
  ProductListStatus,
  Exclude<FreeableLine, "hidden">
> = {
  active: "link",
  archived: "plain",
};

function listStartOf(asLeft: ListOpening | null) {
  return {
    query: asLeft?.query ?? "",
    restored: asLeft !== null,
    scrollY: asLeft?.scrollY ?? 0,
    status: asLeft?.filter === "archived" ? "archived" : "active",
  } as const;
}

/**
 * The product the address names, on an entry that was left with the other list chosen: opening it would take the choice
 * away.
 */
function isOfTheListLeftBehind(
  start: ReturnType<typeof listStartOf>,
  product: ProductReadModel
): boolean {
  return (
    start.restored &&
    (product.status === "archived") !== (start.status === "archived")
  );
}

export function ProductsPage() {
  const { organizationId } = useCurrentOrganization();
  const { opening, remember, rememberOnLink } = useListReturn(
    "products",
    organizationId
  );
  if (opening === undefined) {
    return <PageLoading />;
  }
  return (
    <ProductsScreen
      listStart={listStartOf(opening)}
      remember={remember}
      rememberOnLink={rememberOnLink}
    />
  );
}

type ProductsScreenProps = Pick<
  ReturnType<typeof useListReturn>,
  "remember" | "rememberOnLink"
> & { listStart: ReturnType<typeof listStartOf> };

function ProductsScreen({
  listStart,
  remember,
  rememberOnLink,
}: ProductsScreenProps) {
  const { organization, organizationId } = useCurrentOrganization();
  const workspace = useLocalWorkspace(organizationId);
  const [status, setStatus] = useState<ProductListStatus>(listStart.status);
  const {
    categories,
    isLoading,
    loadError,
    products,
    refresh,
    syncStates,
    takeCategories,
  } = useProductsData(workspace, organizationId, status);
  const [query, setQuery] = useState(listStart.query);
  // what the page kept when it was left for another screen of the app, back once
  const [returned] = useState(
    () => takeKept<ProductsReturn>(returnKey(organizationId)) ?? NOTHING_KEPT
  );
  // the product dialog: a new product (`null`) or one that exists, on one of its tabs
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogProductId, setDialogProductId] = useState<string | null>(null);
  const [dialogTab, setDialogTab] = useState<ProductTab>("dados");
  const [focusVariantId, setFocusVariantId] = useState<string | null>(null);
  const [focusPrice, setFocusPrice] = useState(false);
  // what Esc, "Fechar" or the step back left typed: the new product and the edit have a slot each
  const [keptNew, setKeptNew] = useState(returned.keptNew);
  const [keptEdit, setKeptEdit] = useState(returned.keptEdit);
  // the list the product of the kept draft was on when its dialog was dismissed: coming back to it keeps the draft
  const keptListRef = useRef<KeptList | null>(returned.keptList);
  // where the focus goes back to when the dialog closes without a message to read: what opened it
  const originRef = useRef<() => HTMLElement | null>(() => null);
  // the tabs of the dialog with work not saved yet: a save of the data does not close the dialog over it
  const unsentTabsRef = useRef<UnsentTab[]>([]);
  // the product of the open dialog as the list showed it last: what is said once the product is gone
  const lastShownRef = useRef<LastShown | null>(null);
  // the newest product the save of the data brought (its answer, or the read after a conflict), until the list has it
  const savedProductRef = useRef<ProductReadModel | null>(null);
  // the list has the product of the dialog, as of the last render: an answer reads it after its awaits
  const isListedRef = useRef<boolean>(false);
  // a window of this page is on screen (product, import or delete), read the same way: the one open when the answer
  // comes may not have been open at the send
  const windowShownRef = useRef<boolean>(false);
  // until a later save of the same product and kind succeeds or the form is thrown away, leaving the list must not say
  // that what was sent was not saved
  const unansweredRef = useRef(returned.unanswered);
  const {
    baseRef: editBaseRef,
    baseToSend,
    isTypedOver,
    learnFromFailure,
    sendOwnWrite,
    writesRef: ownWritesRef,
  } = useEditVersion({ organizationId, status, workspace }, returned.ownWrites);
  // the form of the dialog: what is kept of it lives in the slots
  const [draft, setDraft] = useState<ProductDraft>(emptyDraft);
  // what a new product's form opened with (empty, or the searched name): only what differs from it was typed
  const [start, setStart] = useState<ProductDraft>(emptyDraft);
  // what was typed in the variants and not saved (configuration, SKU, price), kept like the data by Esc, × and the step
  // back (the dialog's popup leaves the page when it closes, and the fields with it); "Cancelar" and its save drop it
  const [variantsDraft, setVariantsDraft] = useState<KeptVariants | null>(
    returned.variantsDraft
  );
  // counts the refusals of the chosen category: the form opens "Mais detalhes" and takes the focus to it
  const [categoryRefusal, setCategoryRefusal] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [createdNotice, setCreatedNotice] = useState<string | null>(null);
  // the product the last action archived: the notice offers to restore it
  const [undoProduct, setUndoProduct] = useState<ProductReadModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  // what goes with the plan's limit refusal (corte 61b, corte 1.6); shown only while that error is shown
  const { help: limitHelp, show: showLimitHelp } = useLimitHelp();
  // a product created, the variants saved in the dialog or a spreadsheet imported change the use: the warning at the end of the list reads it again
  const [usageVersion, setUsageVersion] = useState(0);
  const nearLimit = useNearLimit("variants", usageVersion);
  const showLimitHelpOn = useCallback(
    (cause: unknown, action: "create" | "update") => {
      if (action === "create" && isLimitReached(cause)) {
        showLimitHelp("variants");
      }
    },
    [showLimitHelp]
  );
  // the product of the address could not be read: what to say and whether trying again can help
  const [linkFailure, setLinkFailure] = useState<ProductLinkFailure | null>(
    null
  );
  const {
    endRowAction,
    isActing,
    isSaving,
    pendingAction,
    saving,
    setSaving,
    startRowAction,
  } = useInFlight();
  const rowAnswersRef = useRef(NO_ROW_ANSWERS);
  // the names of the product the open form creates: born with the first try, kept for its retries, dropped with the form
  const newProductNames = useRef<NewProductIds | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const { askedByTitle, importButtonRef, newButtonRef, title } =
    useTitleButtons();
  const feedbackRef = useRef<HTMLDivElement>(null);
  const noticeRef = useRef<string | null>(null);
  noticeRef.current = notice;
  // the row's notice left on the page by closing the product's window: already there, it takes no focus
  const noticeKeptRef = useRef<string | null>(null);
  const noticeToFocus = useCallback(
    () =>
      noticeRef.current === noticeKeptRef.current ? null : noticeRef.current,
    []
  );

  /**
   * The result of an action is said at the top of the screen, and a person far down the list is taken to it. The
   * focus moves in an effect, after the render that draws the message: a timer could run before it.
   */
  const focusFeedback = useFeedbackFocus(feedbackRef);
  const listIsShown = !(isLoading || loadError);
  const listFocus = useRowsFocus(listIsShown, isActing);
  /** After a save: the alert takes the focus, or the category when the category was refused (the form moves it). */
  const focusAfterSave = useCallback(
    (categoryRefused: boolean) => {
      if (categoryRefused) {
        setCategoryRefusal((count) => count + 1);
      } else {
        focusFeedback();
      }
    },
    [focusFeedback]
  );

  /** After a tab was chosen for the person (the address, "Ver arquivados"): the focus goes to the selected tab, in an effect, after it is drawn. */
  const [tabFocus, setTabFocus] = useState(0);
  useEffect(() => {
    if (tabFocus > 0) {
      rootRef.current
        ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
        ?.focus();
    }
  }, [tabFocus]);

  /** What the last action said goes away when another starts. */
  const clearMessages = useCallback(() => {
    setError(null);
    setLinkFailure(null);
    setNotice(null);
    setUndoProduct(null);
  }, []);

  const handleImportLoadFailed = useCallback(() => {
    setError(IMPORT_LOAD_FAILED);
    focusFeedback();
  }, [focusFeedback]);
  const {
    closeImport,
    Dialog: ImportDialog,
    loading: importLoading,
    open: importOpen,
    openImport,
  } = useImportDialog(handleImportLoadFailed);
  // a tab with unsent work stays drawn after the person leaves it: the import would arrive over the other tab
  const tabActive = useTabActive();
  useLayoutEffect(() => {
    if (!tabActive && importLoading) {
      closeImport();
    }
  }, [closeImport, importLoading, tabActive]);
  /** The person went to do something else: an import still downloading would arrive over it; one on screen stays. */
  const giveUpImportDownload = useCallback(() => {
    if (importLoading) {
      closeImport();
    }
  }, [closeImport, importLoading]);
  const [importOpenIn, setImportOpenIn] = useState<ImportMode>("products");
  const handleImport = useCallback(
    (mode: ImportMode) => {
      clearMessages();
      // the address (`?importar=1`, `?importar=entrada`) opens it too: without a connection it says why instead of a download that fails
      if (!browserConnection.isOnline()) {
        setError(IMPORT_NEEDS_CONNECTION);
        focusFeedback();
        return;
      }
      setImportOpenIn(mode);
      openImport();
    },
    [clearMessages, focusFeedback, openImport]
  );
  const handleHeaderImport = useCallback(
    () => handleImport("products"),
    [handleImport]
  );
  // after "Ver os produtos" the focus goes to the notice of what entered, not back to the button
  const importFinalFocus = useCallback(
    () => (noticeRef.current ? false : (importButtonRef.current ?? true)),
    [importButtonRef]
  );
  const handleShowImported = useCallback(
    (entered: number) => {
      clearMessages();
      setNotice(importedNotice(entered));
      // the search typed before the import would hide what entered
      setQuery("");
      closeImport();
    },
    [clearMessages, closeImport]
  );
  // what the import said takes the focus once the dialog is gone, on the notice itself (as `handleDialogClosed`)
  const handleImportClosed = useCallback(() => {
    setImportOpenIn("products");
    if (noticeRef.current) {
      focusLater(() => feedbackRef.current?.focus());
    }
  }, []);
  const handleImported = useCallback(() => {
    // the products live on the server: bring them to this device, then show them
    workspace?.runtime.syncNow().catch(() => undefined);
    setUsageVersion((version) => version + 1);
    refresh();
  }, [refresh, workspace]);

  /**
   * Opens the dialog of a product (or of a new one) on a tab, with what was kept of it. A new product with nothing
   * kept starts empty, or from the searched name, and gets new names at its first try.
   */
  const openDialog = useCallback(
    (
      product: ProductReadModel | null,
      tab: ProductTab,
      fromSearch?: ProductDraft
    ) => {
      giveUpImportDownload();
      // what an earlier send said left the screen with the dialog it was said in
      unansweredRef.current = unansweredRef.current.map((mark) => ({
        ...mark,
        message: null,
      }));
      if (product) {
        const newest = newestOf(product, savedProductRef.current);
        const kept = keptEdit?.productId === product.id ? keptEdit : null;
        editBaseRef.current =
          (kept?.draft ? kept.base : null) ?? editBaseOf(newest);
        setDraft(kept?.draft ?? productDraftOf(newest));
        // one slot for edits: what another product's held goes, its variants too
        setKeptEdit(null);
        setVariantsDraft((current) =>
          current?.productId === product.id ? current : null
        );
      } else {
        const opening = fromSearch ?? emptyDraft;
        const form = keptNew ?? {
          draft: opening,
          names: null,
          start: opening,
        };
        newProductNames.current = form.names;
        setDraft(form.draft);
        setStart(form.start);
        setKeptNew(null);
      }
      // back to where the person was: the row (Dados), the row's menu (Variantes, Imagens) or the new button
      const opener = tab === "dados" ? "[data-row-open]" : "[aria-haspopup]";
      // looked up when the dialog closes: a list read again draws its rows and its buttons anew.
      // One that is off the screen then (being read again, or gone) gives the title
      let selector = fromSearch ? "[data-create-from-search]" : null;
      if (product) {
        selector = `[data-product-id="${product.id}"] ${opener}`;
      }
      originRef.current = () =>
        (selector
          ? rootRef.current?.querySelector<HTMLElement>(selector)
          : newButtonRef.current) ?? listFocus.title.current;
      setDialogProductId(product?.id ?? null);
      setDialogTab(tab);
      setFocusVariantId(null);
      setFocusPrice(false);
      clearMessages();
      rowAnswersRef.current = NO_ROW_ANSWERS;
      noticeKeptRef.current = null;
      setDialogOpen(true);
    },
    [
      clearMessages,
      editBaseRef,
      giveUpImportDownload,
      keptEdit,
      keptNew,
      listFocus.title,
      newButtonRef,
    ]
  );

  const handleDraftChange = useCallback(
    (field: keyof ProductDraft, value: string) => {
      setDraft((current) => ({ ...current, [field]: value }));
    },
    []
  );

  /** What a failed save of the data teaches; after a conflict the form goes over the product read again. */
  const learnAndReread = useCallback(
    async (...failure: Parameters<typeof learnFromFailure>) => {
      const reread = await learnFromFailure(...failure);
      if (reread) {
        savedProductRef.current = reread.product;
        if (reread.categories) {
          takeCategories(reread.categories);
        }
        setDraft(reread.draftOver);
      }
    },
    [learnFromFailure, takeCategories]
  );

  /**
   * After a save of the data: the variants or the images typed in another tab are not sent by that button, so the dialog
   * stays over them. A product that left the list while it was sent has no dialog to stay in: it closes on what the save
   * said, and the variants kept for it still count as not sent.
   */
  const staysAfterSave = useCallback(
    (product: ProductReadModel, unsent: readonly UnsentTab[]): boolean => {
      if (!keepsDialogOpen(unsent, variantsDraft, product.id)) {
        return false;
      }
      if (isListedRef.current) {
        setDraft(productDraftOf(product));
        return true;
      }
      setKeptEdit({
        base: editBaseRef.current,
        draft: null,
        productId: product.id,
      });
      return false;
    },
    [editBaseRef, variantsDraft]
  );

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const editingProduct = products.find(
        (product) => product.id === dialogProductId
      );
      if (dialogProductId && !editingProduct) {
        setError(
          leftListMessage(
            lastShownRef.current,
            dialogProductId,
            draft,
            variantsDraft,
            unsentTabsRef.current.length > 0
          )
        );
        focusFeedback();
        refresh();
        return;
      }
      const action = editingProduct ? "update" : "create";
      // a refusal of the category takes the focus to the category instead of the alert
      let categoryRefused = false;
      setSaving(action);
      setError(null);
      setNotice(null);
      setUndoProduct(null);
      let sent: EditBase | null = null;
      try {
        if (editingProduct) {
          sent = await baseToSend(
            newestOf(editingProduct, savedProductRef.current)
          );
          const result = await orpcClient.product.update({
            categoryId: draft.categoryId || null,
            description: draft.description.trim() || null,
            expectedVersion: sent.version,
            id: editingProduct.id,
            name: draft.name,
            organizationId,
          });
          editBaseRef.current = editBaseOf(result.product);
          savedProductRef.current = result.product;
          unansweredRef.current = withoutSend(
            unansweredRef.current,
            result.product.id,
            "data"
          );
          await keepLocalRow(workspace, result.product);
          const unsent = unsentTabsRef.current;
          setNotice(editNotice(result.product, result.changed, unsent));
          // an archive may have answered during the send: its "Desfazer" does not go beside another sentence
          setUndoProduct(null);
          if (staysAfterSave(result.product, unsent)) {
            refresh();
            return;
          }
        } else {
          newProductNames.current ??= newProductIds();
          // once sent, the searched name is the person's too: kept, with the names, as any send that failed
          setStart(emptyDraft);
          const created = await createFromDraft(
            workspace,
            organizationId,
            draft,
            {
              ids: newProductNames.current,
              today: calendarDayInTimezone(new Date(), organization.timezone),
            }
          );
          if (created === null) {
            return;
          }
          setNotice(created);
          setCreatedNotice(created);
          setUndoProduct(null);
          setUsageVersion((version) => version + 1);
          setQuery((current) => queryThatFinds(current, draft.name));
          newProductNames.current = null;
        }
        setDialogOpen(false);
        refresh();
      } catch (cause: unknown) {
        if (isProductAlreadyCreated(cause)) {
          // the first try was saved with other data: the next one is a new product, not a retry
          newProductNames.current = null;
        }
        await learnAndReread(cause, sent, draft);
        const message = productErrorMessage(cause, action);
        unansweredRef.current = unansweredAfter(
          unansweredRef.current,
          cause,
          sent,
          message
        );
        setError(message);
        showLimitHelpOn(cause, action);
        categoryRefused = isCategoryRefusal(cause, action);
        refresh();
      } finally {
        setSaving(null);
        focusAfterSave(categoryRefused);
      }
    },
    [
      baseToSend,
      dialogProductId,
      draft,
      editBaseRef,
      learnAndReread,
      variantsDraft,
      showLimitHelpOn,
      focusAfterSave,
      staysAfterSave,
      organization.timezone,
      organizationId,
      products,
      refresh,
      setSaving,
      workspace,
    ]
  );

  const handleStatus = useCallback(
    (value: ProductListStatus) => {
      if (value === "archived") {
        giveUpImportDownload();
      }
      setStatus(value);
      clearMessages();
      // the variants typed for a product of the other list go with it
      if (value !== status) {
        setVariantsDraft((current) =>
          current && keptStaysOn(keptListRef.current, current.productId, value)
            ? current
            : null
        );
      }
      // the draft kept for a product of the other list goes with it (a new product's draft stays)
      setKeptEdit((current) =>
        current && keptStaysOn(keptListRef.current, current.productId, value)
          ? current
          : null
      );
    },
    [clearMessages, giveUpImportDownload, status]
  );

  /**
   * "Ver arquivados" and `?arquivados=1`: the list on "Arquivados", the focus on its tab. What the dialog that sent the
   * person here kept stays for the way back to the list it came from.
   */
  const handleViewArchived = useCallback(() => {
    // the dialog closing over this leaves the focus where it is sent here, not on the title
    originRef.current = () => null;
    giveUpImportDownload();
    setStatus("archived");
    clearMessages();
    setTabFocus((count) => count + 1);
  }, [clearMessages, giveUpImportDownload]);

  /** What was typed in the new product's form, when it is on screen, goes to its slot with the names of its sends. */
  const keepTypedNew = useCallback(() => {
    if (isTypedNewOnScreen(dialogOpen, dialogProductId, draft, start)) {
      setKeptNew({ draft, names: newProductNames.current, start });
    }
  }, [dialogOpen, dialogProductId, draft, start]);

  // `?produto=`, `?novo=1` and `?arquivados=1`: the dialog the address names opens, on the variants of the product or for a new one
  const { retry: retryLink } = useProductsLink(
    workspace,
    organizationId,
    {
      onArchived: archivedOfAddress(listStart.restored, handleViewArchived),
      onImport: handleImport,
      onNew: () => openDialog(null, "dados"),
      onNotice: (message) => {
        setLinkFailure(null);
        setError(message);
        focusFeedback();
      },
      onProduct: (product, variantId) => {
        // nothing takes a form away while its send is on the way: what it answers belongs to that form
        if (isSaving || isOfTheListLeftBehind(listStart, product)) {
          return;
        }
        // the address can answer over a new product's form already filled
        keepTypedNew();
        setStatus(product.status === "archived" ? "archived" : "active");
        openDialog(product, "variantes");
        setFocusVariantId(variantId);
      },
      onReadFailed: setLinkFailure,
    },
    askedByTitle
  );
  const handleRetryLink = useCallback(() => {
    setLinkFailure(null);
    retryLink();
  }, [retryLink]);
  // the list's "Tentar novamente" also reads the product of the address again, so the panel opens on the second try
  const handleRetryList = useCallback(() => {
    handleRetryLink();
    refresh();
  }, [handleRetryLink, refresh]);

  const handleNew = useCallback(() => openDialog(null, "dados"), [openDialog]);
  useTitleActions(
    title,
    (action) => {
      if (status !== "active") {
        handleStatus("active");
      }
      if (action === "new") {
        handleNew();
      } else {
        handleHeaderImport();
      }
    },
    importLoading,
    status
  );
  const handleNewFromSearch = useCallback(
    () => openDialog(null, "dados", draftFromSearch(query)),
    [openDialog, query]
  );
  const handleEdit = useCallback(
    (product: ProductReadModel) => openDialog(product, "dados"),
    [openDialog]
  );
  const handleManageVariants = useCallback(
    (product: ProductReadModel, price?: boolean) => {
      openDialog(product, "variantes");
      setFocusPrice(price === true);
    },
    [openDialog]
  );
  const handleManageMedia = useCallback(
    (product: ProductReadModel) => openDialog(product, "imagens"),
    [openDialog]
  );

  /** The window the person closes takes what it said with it; what the rows answered under it is said again. */
  const dropWindowMessages = useCallback(() => {
    const kept = rowAnswersRef.current;
    noticeKeptRef.current = kept.notice;
    setError(kept.error);
    setNotice(kept.notice);
    setUndoProduct(kept.undo);
  }, []);

  /** "Cancelar": the dialog closes and what was typed is thrown away. */
  const handleCancelDialog = useCallback(() => {
    // a new product's "Cancelar" leaves the variants typed for the product being edited
    if (dialogProductId !== null) {
      setVariantsDraft(null);
      // what is typed from here on was not sent
      unansweredRef.current = unansweredRef.current.filter(
        (mark) => mark.productId !== dialogProductId
      );
    }
    setDialogOpen(false);
    dropWindowMessages();
  }, [dialogProductId, dropWindowMessages]);

  /**
   * Esc, "Fechar" and the step back: the dialog closes and a draft that changed stays, in memory, for its next opening
   * (one that did not change is not kept: the next opening starts from the product as the list has it then).
   */
  const handleDismissDialog = useCallback(() => {
    keepTypedNew();
    if (dialogProductId !== null) {
      const listed = products.find((item) => item.id === dialogProductId);
      const saved = listed && newestOf(listed, savedProductRef.current);
      // untouched since it opened is not typed, even if the product changed elsewhere meanwhile
      if (isEditUnsent(draft, saved, null) && isTypedOver(draft)) {
        setKeptEdit({
          base: editBaseRef.current,
          draft,
          productId: dialogProductId,
        });
      }
      keptListRef.current = { productId: dialogProductId, status };
    }
    setDialogOpen(false);
    dropWindowMessages();
  }, [
    dialogProductId,
    draft,
    dropWindowMessages,
    editBaseRef,
    isTypedOver,
    keepTypedNew,
    products,
    status,
  ]);

  /** The form is empty again only once the dialog has finished closing: what was kept is in its slot. */
  const handleDialogClosed = useCallback(() => {
    newProductNames.current = null;
    setDialogProductId(null);
    setDraft(emptyDraft);
    setStart(emptyDraft);
    // what the save said takes the focus, on the notice itself
    if (noticeToFocus()) {
      focusLater(() => feedbackRef.current?.focus());
      // below 760 px the step that takes the dialog's entry out of the history puts the page back where it was
      // scrolled, and focusing what has the focus does not scroll: the notice is brought to view after that step
      dialogEntries().afterSteps(() =>
        focusLater(() =>
          feedbackRef.current?.scrollIntoView?.({ block: "nearest" })
        )
      );
    }
  }, [noticeToFocus]);

  /** With a message to read the focus goes to it once the dialog is gone; without one, back to what opened it. */
  const finalFocus = useCallback(
    () => (noticeToFocus() ? false : (originRef.current() ?? true)),
    [noticeToFocus]
  );

  const handleUnsentTabs = useCallback((tabs: UnsentTab[]) => {
    unsentTabsRef.current = tabs;
  }, []);

  const handleVariantsDraftChange = useCallback(
    (productId: string, next: VariantConfigurationDraft | null) => {
      setVariantsDraft((current) =>
        keptWithConfiguration(current, productId, next)
      );
    },
    []
  );

  const keepFields = useCallback<FieldKeeper["keep"]>(
    (productId, name, drafts) => {
      setVariantsDraft((current) =>
        keptWithFields(current, productId, name, drafts)
      );
    },
    []
  );
  const forgetField = useCallback<FieldKeeper["forget"]>(
    (productId, name, variantId, sent) => {
      setVariantsDraft((current) =>
        keptWithoutField(current, productId, name, variantId, sent)
      );
    },
    []
  );
  const noteSend = useCallback<NoteSend>((productId, send, end) => {
    const marks = unansweredRef.current;
    if (end === "saved") {
      unansweredRef.current = withoutSend(marks, productId, send);
    } else if (end === "refused") {
      unansweredRef.current = marks.map((mark) =>
        mark.productId === productId && mark.send === send
          ? { ...mark, message: null }
          : mark
      );
    } else {
      unansweredRef.current = withUnanswered(marks, {
        message: end.said,
        productId,
        send,
      });
    }
  }, []);
  const keptFields =
    variantsDraft !== null && variantsDraft.productId === dialogProductId
      ? variantsDraft.fields
      : NO_KEPT_FIELDS;
  const fieldKeeper = useMemo<FieldKeeper>(
    () => ({ fields: keptFields, forget: forgetField, keep: keepFields }),
    [keptFields, forgetField, keepFields]
  );

  const handleVariantsUpdated = useCallback(
    (_product: ProductReadModel) => {
      // The variants live on the server: bring them to this device, then show them.
      workspace?.runtime.syncNow().catch(() => undefined);
      setUsageVersion((version) => version + 1);
      refresh();
    },
    [refresh, workspace]
  );

  // the latest refusal of a row owns the error: the read of an earlier one must not rewrite it
  const latestRefusalRef = useRef(0);
  const handleProductAction = useCallback(
    async (product: ProductReadModel, action: RowAction, isUndo = false) => {
      const command = `${action}:${product.id}`;
      giveUpImportDownload();
      startRowAction(command);
      setError(null);
      // the undo keeps the archived notice (and its button) until the restore works: a failure can be tried again
      if (!isUndo) {
        setNotice(null);
        setUndoProduct(null);
      }
      try {
        const result = await sendOwnWrite(product.id, product.version, () =>
          orpcClient.product[action]({
            expectedVersion: product.version,
            id: product.id,
            organizationId,
          })
        );
        await keepLocalRow(workspace, result.product);
        const actionLabel = action === "archive" ? "arquivado" : "restaurado";
        const answer = result.changed
          ? `Produto “${result.product.name}” ${actionLabel}.`
          : `O produto “${result.product.name}” já estava nesse estado.`;
        const undo =
          action === "archive" && result.changed ? result.product : null;
        rowAnswersRef.current = {
          ...rowAnswersRef.current,
          notice: answer,
          undo,
        };
        setNotice(answer);
        setUndoProduct(undo);
        refresh();
        setUsageVersion((version) => version + 1);
      } catch (cause: unknown) {
        const claimsReread = productErrorClaimsReread(cause, action);
        const first = rowRefusal(
          action,
          product.name,
          claimsReread
            ? PRODUCT_CHANGED_ASK_REFRESH
            : productErrorMessage(cause, action)
        );
        latestRefusalRef.current += 1;
        const refusal = latestRefusalRef.current;
        rowAnswersRef.current = { ...rowAnswersRef.current, error: first };
        setError(first);
        rereadList(workspace, refresh).then((read) => {
          if (read && claimsReread && refusal === latestRefusalRef.current) {
            const reread = rowRefusal(
              action,
              product.name,
              productErrorMessage(cause, action)
            );
            if (rowAnswersRef.current.error === first) {
              rowAnswersRef.current = {
                ...rowAnswersRef.current,
                error: reread,
              };
            }
            setError((shown) => (shown === first ? reread : shown));
          }
        });
      } finally {
        endRowAction(command);
        listFocus.release();
        // an open window keeps it: the product's says the answer inside it, the others leave it on the page
        if (!windowShownRef.current) {
          focusFeedback();
        }
      }
    },
    [
      endRowAction,
      focusFeedback,
      giveUpImportDownload,
      listFocus.release,
      organizationId,
      refresh,
      sendOwnWrite,
      startRowAction,
      workspace,
    ]
  );

  const handleArchiveProduct = useCallback(
    (product: ProductReadModel) => handleProductAction(product, "archive"),
    [handleProductAction]
  );
  const handleRestoreProduct = useCallback(
    (product: ProductReadModel) => handleProductAction(product, "restore"),
    [handleProductAction]
  );

  const handleUndoArchive = useCallback(() => {
    if (undoProduct) {
      handleProductAction(undoProduct, "restore", true);
    }
  }, [handleProductAction, undoProduct]);
  const dropArchivedNotice = useCallback(() => {
    setNotice(null);
    setUndoProduct(null);
  }, []);
  useDropRestoredUndo({
    archived: undoProduct,
    drop: dropArchivedNotice,
    error,
    feedbackRef,
    focusFeedback,
    notice,
    rows: products,
  });

  const listedProduct = products.find(
    (product) => product.id === dialogProductId
  );
  isListedRef.current = listedProduct !== undefined;
  const dialogRow = useRowKeptWhileSending(
    listedProduct,
    dialogProductId,
    saving === "update"
  );
  const dialogProduct = dialogRow
    ? newestOf(dialogRow, savedProductRef.current)
    : null;
  const dialogStockHref = productStockHref(dialogProduct, organization.role);
  const dialogShown =
    dialogOpen && (dialogProductId === null || dialogProduct !== null);
  const onDialogClosed = useUnlessAwaitingProduct(
    dialogOpen,
    dialogShown,
    handleDialogClosed
  );
  // the draft stays kept, as when Esc closes the dialog
  const handleProductLeft = useCallback(
    (productId: string, left: ProductDraft, message: string) => {
      // untouched data is not kept: back on the list, the product opens as the list has it then
      const typed = isEditUnsent(left, undefined, lastShownRef.current);
      setKeptEdit({
        base: editBaseRef.current,
        draft: typed ? left : null,
        productId,
      });
      setDialogOpen(false);
      setUndoProduct(null);
      const unanswered = unansweredRef.current.filter(
        (mark) => mark.productId === productId
      );
      if (unanswered.length > 0) {
        // only the error of such a send stays: it says the change may have been saved
        setError((shown) => errorOfUnanswered(unanswered, shown));
        setNotice(leftListNotice(lastShownRef.current?.name ?? null, false));
      } else {
        setError(null);
        setNotice(message);
      }
      focusFeedback();
    },
    [editBaseRef, focusFeedback]
  );
  useLeftListNotice({
    dialogOpen,
    dialogProduct,
    dialogProductId,
    dialogShown,
    draft,
    lastShownRef,
    onLeft: handleProductLeft,
    unsentTabsRef,
    variantsDraft,
  });
  useHoldSwap(
    holdsUnsentProductWork({
      dialogOpen,
      dialogProductId,
      draft,
      keptEdit,
      keptNew,
      lastShown: lastShownRef.current,
      products,
      savedProduct: savedProductRef.current,
      start,
      variantsDraft,
    })
  );
  // the page leaves the tree when the app opens another screen with no load: a kept draft waits for "voltar"
  const toReturn = useRef<ProductsReturn | null>(null);
  toReturn.current = toKeep({
    keptEdit,
    keptList: keptListRef.current,
    keptNew,
    ownWrites: ownWritesRef.current,
    unanswered: unansweredRef.current,
    variantsDraft,
  });
  useEffect(
    () => () => {
      const kept = toReturn.current;
      // the marks are read now: a section's answer draws nothing on the page
      keepForReturn(
        returnKey(organizationId),
        kept && { ...kept, unanswered: unansweredRef.current }
      );
    },
    [organizationId]
  );
  const visibleProducts = filterProducts(products, query);
  const page = useListPage(visibleProducts, `${status}\n${query}`);
  const isOffline = workspace !== null && !workspace.online;
  useScrollBackOnce(listIsShown, listStart.scrollY);
  const keepList = useCallback(
    () => remember({ filter: status, query }),
    [query, remember, status]
  );
  const handleLeaveByLink = useCallback(
    (event: MouseEvent<HTMLDivElement>) =>
      rememberOnLink(event, { filter: status, query }),
    [query, rememberOnLink, status]
  );
  // the delete dialog closed by itself: the notice, not the product's menu, is where the focus goes
  const leftListRef = useRef<boolean>(false);
  const handleDeleteStart = useCallback(() => {
    leftListRef.current = false;
    // the address's failure goes too: shown again after a reread, it would take the focus from the question
    clearMessages();
    closeImport();
  }, [clearMessages, closeImport]);
  const handleDeleted = useCallback((product: ProductReadModel) => {
    setKeptEdit((current) => unlessOf(current, product.id));
    setVariantsDraft((current) => unlessOf(current, product.id));
    setNotice(`Produto “${product.name}” excluído.`);
    setUndoProduct(null);
    setUsageVersion((version) => version + 1);
  }, []);
  const handleLeftList = useCallback((message: string) => {
    leftListRef.current = true;
    setNotice(message);
    setUndoProduct(null);
  }, []);
  const productDelete = useProductDelete({
    isLoading,
    onDeleted: handleDeleted,
    onLeftList: handleLeftList,
    onStart: handleDeleteStart,
    organizationId,
    products,
    refresh,
    workspace,
  });
  windowShownRef.current = isWindowShown({
    deleteTarget: productDelete.target,
    importDialog: ImportDialog,
    importOpen,
    productShown: dialogShown,
  });
  const deleteFinalFocus = productDelete.finalFocus;
  const handleDeleteFinalFocus = useCallback(() => {
    if (leftListRef.current) {
      return feedbackRef.current ?? true;
    }
    const target = deleteFinalFocus();
    // no menu to go back to: an answer that came with the question open has the list being read again
    return target === true ? (listFocus.title.current ?? true) : target;
  }, [deleteFinalFocus, listFocus.title]);
  const askDelete = productDelete.ask;
  const handleDeleteProduct = useCallback(
    (product: ProductReadModel) => askDelete(product, page.items),
    [askDelete, page.items]
  );
  const feedbackError = linkFeedbackError(
    error,
    linkFailure,
    listIsShown,
    handleRetryLink
  );
  const retryFocus = useFocusTitleWhenGone(
    isRetryShown(loadError, dialogShown, feedbackError.onRetry),
    listFocus.title
  );
  const shownLimitHelp =
    feedbackError.message === PRODUCT_LIMIT_REACHED ? limitHelp : null;
  // the person is taken to the alert of the address when it appears (not before: the list's own may replace it)
  const linkAlertShown = feedbackError.fromLink;
  useEffect(() => {
    if (linkAlertShown) {
      focusFeedback();
    }
  }, [focusFeedback, linkAlertShown]);

  return (
    <ListLeaveScope value={keepList}>
      <ViewArchivedScope value={handleViewArchived}>
        <FreeableLineScope value={FREEABLE_LINE[status]}>
          <div
            className="products-page"
            onClickCapture={handleLeaveByLink}
            ref={rootRef}
          >
            <div className="grid gap-4">
              <ProductsHeader
                buttonRef={newButtonRef}
                importButtonRef={importButtonRef}
                isOffline={isOffline}
                loadingImport={importLoading}
                onImport={handleHeaderImport}
                onNew={handleNew}
                showNew={status === "active"}
                titleRef={retryFocus.title}
              />
              {isOffline ? (
                <div className={REGISTRY_LIST_WIDTH}>
                  <OfflineNotice id={OFFLINE_NOTICE_ID}>
                    Cadastrar funciona e é enviado depois; editar, arquivar,
                    variantes e imagens precisam de conexão.
                  </OfflineNotice>
                </div>
              ) : null}
              {/* while the dialog is open it covers this part of the screen: what the actions say is said inside it */}
              <ResultNotice
                className={REGISTRY_LIST_WIDTH}
                error={dialogShown ? null : feedbackError.message}
                errorExtra={<LimitHelp help={shownLimitHelp} />}
                notice={dialogShown ? null : notice}
                noticeAction={createAnotherAction(
                  notice,
                  createdNotice,
                  status,
                  handleNew
                )}
                onRetryBlur={retryFocus.onBlur}
                onRetryError={feedbackError.onRetry}
                onRetryFocus={retryFocus.onFocus}
                onUndo={undoProduct ? handleUndoArchive : undefined}
                regionRef={feedbackRef}
                undoDisabled={isOffline || isActing}
                undoReasonId={isOffline ? OFFLINE_NOTICE_ID : undefined}
              />

              {/* the dialog of a product that exists opens once the product is in the list (an address can name it first);
              "Conhecer o Pro" inside it closes it as Esc does, keeping the draft */}
              <LimitLeaveScope value={handleDismissDialog}>
                <KeptFieldsScope value={fieldKeeper}>
                  <OwnWriteScope value={sendOwnWrite}>
                    <SendNoteScope value={noteSend}>
                      <ProductDialog
                        categories={categories}
                        categoryRefusal={categoryRefusal}
                        draft={draft}
                        error={dialogShown ? feedbackError.message : null}
                        errorExtra={<LimitHelp help={shownLimitHelp} />}
                        feedbackRef={feedbackRef}
                        finalFocus={finalFocus}
                        focusPrice={focusPrice}
                        focusVariantId={focusVariantId}
                        isOffline={isOffline}
                        isPending={isSaving}
                        notice={dialogShown ? notice : null}
                        onCancel={handleCancelDialog}
                        onChange={handleDraftChange}
                        onClosed={onDialogClosed}
                        onDismiss={handleDismissDialog}
                        onProductUpdated={handleVariantsUpdated}
                        onSubmit={handleSubmit}
                        onTabChange={setDialogTab}
                        onUnsentTabsChange={handleUnsentTabs}
                        onVariantsDraftChange={handleVariantsDraftChange}
                        open={dialogShown}
                        organizationId={organizationId}
                        product={dialogProduct}
                        stockHref={dialogStockHref}
                        tab={dialogTab}
                        variantsDraft={keptConfigurationOf(
                          variantsDraft,
                          dialogProductId
                        )}
                      />
                    </SendNoteScope>
                  </OwnWriteScope>
                </KeptFieldsScope>
              </LimitLeaveScope>

              <ProductDeleteDialog
                finalFocus={handleDeleteFinalFocus}
                isOffline={isOffline}
                onCancel={productDelete.cancel}
                onConfirm={productDelete.confirm}
                organizationId={organizationId}
                pending={productDelete.pending}
                product={productDelete.target}
                refusal={productDelete.refusal}
                stockHref={productStockHref(
                  productDelete.target,
                  organization.role
                )}
              />

              <ImportDialogSlot
                categories={categories}
                Dialog={ImportDialog}
                finalFocus={importFinalFocus}
                onClose={closeImport}
                onClosed={handleImportClosed}
                onEntered={handleImported}
                onShowProducts={handleShowImported}
                open={importOpen}
                openIn={importOpenIn}
              />

              <div
                className={`grid gap-4 min-[47.5rem]:flex min-[47.5rem]:items-center min-[47.5rem]:justify-between ${REGISTRY_LIST_WIDTH}`}
              >
                <div className="min-w-0 min-[47.5rem]:flex-1">
                  <ProductSearch onChange={setQuery} value={query} />
                </div>
                <SegmentedFilter
                  label="Estado dos produtos"
                  onSelect={handleStatus}
                  options={PRODUCT_STATUS_OPTIONS}
                  value={status}
                />
              </div>
              {loadError ? (
                <LoadErrorNotice
                  message={loadError}
                  onBlur={retryFocus.onBlur}
                  onFocus={retryFocus.onFocus}
                  onRetry={handleRetryList}
                />
              ) : (
                // focus and blur only bubble up from the rows, to know whether the focus was on them when a read takes them off
                // biome-ignore lint/a11y/noNoninteractiveElementInteractions: not an interaction of the block itself
                // biome-ignore lint/a11y/noStaticElementInteractions: see above
                <div
                  className="min-w-0"
                  onBlur={listFocus.onBlur}
                  onFocus={listFocus.onFocus}
                >
                  <ProductList
                    categories={categories}
                    count={countText(
                      listIsShown,
                      visibleProducts.length,
                      products.length,
                      query
                    )}
                    isLoading={isLoading}
                    isOffline={isOffline}
                    loadMore={
                      page.hasMore ? (
                        <LoadMoreButton
                          listHeadingId={PRODUCT_LIST_TITLE_ID}
                          onClick={page.loadMore}
                          shown={page.items.length}
                        />
                      ) : null
                    }
                    onArchive={handleArchiveProduct}
                    onCreateFromSearch={handleNewFromSearch}
                    onDelete={handleDeleteProduct}
                    onEdit={handleEdit}
                    onManageMedia={handleManageMedia}
                    onManageVariants={handleManageVariants}
                    onRestore={handleRestoreProduct}
                    pendingAction={pendingAction}
                    products={page.items}
                    query={query}
                    status={status}
                    syncStates={syncStates}
                    total={products.length}
                  />
                </div>
              )}
              <NearLimitNotice
                freeable={FREEABLE_LINE[status]}
                hidden={feedbackError.message === PRODUCT_LIMIT_REACHED}
                view={nearLimit}
              />
            </div>
          </div>
        </FreeableLineScope>
      </ViewArchivedScope>
    </ListLeaveScope>
  );
}
