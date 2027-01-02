import type {
  InventoryBalanceEntryReadModel,
  PaymentProfileReadModel,
} from "@polaris/contracts";
import { hasCapabilityForRole } from "@polaris/domain/authorization/capabilities";
import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { RefreshButton } from "@/ui/refresh-button";
import { deviceSaleKept } from "../app-shell/first-steps";
import { ScreenTitle } from "../app-shell/screen-title";
import { invalidatePreviousWindow } from "../home/previous-window-copy";
import { useCurrentOrganization } from "../lib/current-organization";
import { browserStorage } from "../lib/current-organization-model";
import { calendarDayInTimezone } from "../lib/dates";
import { focusLater } from "../lib/focus";
import { isSigningOut } from "../lib/sign-out";
import { useHoldSwap } from "../lib/unsent-work";
import { useNow } from "../lib/use-now";
import {
  filterLocalStockEntries,
  localStockEntries,
  readLocalCatalog,
} from "../offline/local-stock-entries";
import type { NamespaceKey } from "../offline/namespace";
import type {
  OfflineRuntime,
  RuntimeContext,
} from "../offline/runtime/offline-runtime";
import { useOfflineRuntime } from "../offline/runtime/runtime-context";
import { isSessionOver } from "../offline/runtime/session-ended";
import { useLocalWorkspace } from "../offline/runtime/use-local-workspace";
import { REDO_DONE_NOTICE, REDO_OPENED_NOTICE } from "../offline/sale-redo";
import {
  finishSaleRedo,
  isOpenRedoDraft,
  readSaleRedos,
} from "../offline/sale-redo-storage";
import { confirmOnServer } from "./confirm-on-server";
import { type ConfirmationOutcome, confirmOnDevice } from "./confirm-outcome";
import { firstSaleIdOf } from "./first-sale-id";
import {
  paymentOfSentForm,
  type RememberedPayment,
  readLastPayment,
  salePresetFrom,
  writeLastPayment,
} from "./last-payment-model";
import {
  KEPT_PRICE_NOTICE,
  mergeLastPrices,
  pricesForVariantChange,
  type RememberedPrices,
  readLastPrices,
  suggestionHint,
  suggestPrices,
  withSuggestedPrices,
  writeLastPrices,
} from "./last-prices-model";
import { OfflineSaleNotice, SavedSalesCard } from "./offline-sale-panels";
import {
  readSaleAttemptState,
  sessionStorageOrNull,
  writeSaleAttempt,
} from "./sale-attempt-storage";
import { ConfirmedSalePanel } from "./sale-confirmed-panel";
import { SaleDraftBar } from "./sale-draft-bar";
import {
  chosenSaleCount,
  DRAFT_EXPIRED_MESSAGE,
  DRAFT_RECORDED_MESSAGE,
  DRAFT_UNREADABLE_MESSAGE,
  draftNewDayNotice,
  draftVariantIds,
  refreshedDraftMessage,
  refreshRestoredItems,
} from "./sale-draft-restore";
import {
  announceSaleSettled,
  peekSaleDraft,
  type SaleDraftRead,
  settleSaleDraftRead,
  subscribeSaleSettled,
  writeSaleDraft,
} from "./sale-draft-storage";
import {
  type AdjustmentDraft,
  acknowledgeProfileReview,
  acknowledgeSecondProfileReview,
  addAdjustment,
  addItem,
  applySalePreset,
  applySplitAction,
  type CatalogView,
  type ChoiceOption,
  cancelDiscard,
  canKeepLockedSaleOnDevice,
  canStartSubmission,
  createBlankSaleForm,
  describePartRefusal,
  describeStockRefusal,
  discardLockedSale,
  editSaleDate,
  editSaleForm,
  endSplit,
  evaluateSaleForm,
  formForOfflineSale,
  formWithDroppedDate,
  type ItemDraft,
  idleSubmission,
  isFormLocked,
  isSaleFormDirty,
  type Loadable,
  otherLinesQuantity,
  type PreparedConfirmation,
  prepareConfirmation,
  profilesView,
  reconcileProfileReload,
  rejectSubmission,
  removeAdjustment,
  removeItem,
  requestDiscard,
  type SaleAttempt,
  type SaleFormState,
  type SaleMethod,
  type SalePreset,
  type SubmissionState,
  saleModeIsOffline,
  selectPaymentMethod,
  selectProfileChoice,
  selectSecondPaymentMethod,
  selectSecondProfileChoice,
  setFirstPartAmount,
  setSecondPartAmount,
  startSplit,
  startSubmission,
  updateAdjustment,
  updateItem,
  updatePayment,
  updateSecondPayment,
  withdrawSalePreset,
} from "./sale-form-model";
import {
  ADD_ITEM_BUTTON_ID,
  AddItemButton,
  ItemEditor,
  ItemsCount,
} from "./sale-item-editor";
import { PaymentSection, type SplitHandlers } from "./sale-payment-section";
import { splitStartBlocker } from "./sale-split-model";
import { SubmitBar, SummaryPanel } from "./sale-summary-panel";
import { saleItemPrefix, saleItemSearchId } from "./sale-variant-picker";
import {
  coversOfStock,
  itemChangesForEntry,
  PICKER_RESULT_LIMIT,
} from "./sale-variant-picker-model";
import { useSaleCatalog } from "./use-sale-catalog";
import { useSaleDraftStamps } from "./use-sale-draft-stamps";

const newId = () => crypto.randomUUID();

type PreparedOk = Extract<PreparedConfirmation, { ok: true }>;

const itemLabels = (items: readonly ItemDraft[]) =>
  new Map(items.map((item) => [item.variantId, item.label]));

type LocalSearch = (query: string) => Promise<{
  entries: readonly InventoryBalanceEntryReadModel[];
  more: boolean;
}>;

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

type LockedSubmission = Extract<SubmissionState, { phase: "locked" }>;

/** The locked sale after a failed keep on this device: still locked, with the reason said first. */
function lockedAfterKeepFailure(
  before: LockedSubmission,
  attempted: SubmissionState
): LockedSubmission {
  const reason =
    attempted.phase === "failed" ? `${attempted.failure.message} ` : "";
  return {
    ...before,
    failure: {
      ...before.failure,
      ...(reason === "" ? {} : { keepReason: reason.trim() }),
      message: `${reason}${before.failure.message}`,
    },
  };
}

function optionsOf(view: CatalogView | null): readonly ChoiceOption[] {
  return view?.kind === "ready" ? view.options : [];
}

function activeCount(
  profiles: Loadable<readonly PaymentProfileReadModel[]>
): number | null {
  return profiles.status === "ready"
    ? profiles.value.filter((profile) => profile.status === "active").length
    : null;
}

/** Under the methods: that the method came from the last sale while it is unchanged, and nothing otherwise. */
function methodHint(
  remembered: RememberedPayment | null,
  form: SaleFormState,
  preset: SalePreset
): string {
  const same =
    remembered !== null &&
    form.payment.method !== "" &&
    form.payment.method === preset.method;
  return same ? "Igual à última venda neste aparelho." : "";
}

/**
 * Focuses the first invalid control (a group of choice cards gives the focus to its first card), or the state line of
 * the parts when the only thing wrong is that they do not close the total: the line says how far they are and has the
 * button that closes them.
 */
function focusFirstInvalidField(splitMismatchFirst = false) {
  window.requestAnimationFrame(() => {
    if (splitMismatchFirst) {
      document.getElementById("sale-split-balance")?.focus();
      return;
    }
    const invalid = document.querySelector<HTMLElement>(
      '[data-sale-form] [aria-invalid="true"]'
    );
    const target =
      invalid?.getAttribute("role") === "radiogroup"
        ? invalid.querySelector<HTMLElement>('[role="radio"]')
        : invalid;
    target?.focus();
  });
}

/**
 * Enter in a field never confirms the sale: only the button does. Cancelling the keydown also stops Base UI's checkbox,
 * whose focus sits on a span and which clicks the submit button by itself. The field must be of this form: a dialog
 * opened from inside it would bubble its Enter up here through the portal, and belongs to its own form.
 */
function keepEnterInField(event: KeyboardEvent<HTMLFormElement>) {
  const { currentTarget, key, target } = event;
  if (
    key === "Enter" &&
    target instanceof Element &&
    target.matches('input, [role="checkbox"]') &&
    target.closest("form") === currentTarget
  ) {
    event.preventDefault();
  }
}

/** Re-evaluating the form every minute keeps "now" honest on a form left open. */
const CLOCK_TICK_MS = 60_000;

function draftReadMessage(read: SaleDraftRead): string | null {
  if (read.kind === "expired") {
    return DRAFT_EXPIRED_MESSAGE;
  }
  return read.kind === "unreadable" ? DRAFT_UNREADABLE_MESSAGE : null;
}

function openRedoNotice(
  redoKey: NamespaceKey | null,
  draft: { startedAt: string | null } | null
): string | null {
  return redoKey !== null &&
    isOpenRedoDraft(
      readSaleRedos(browserStorage(), redoKey),
      draft?.startedAt ?? null
    )
    ? REDO_OPENED_NOTICE
    : null;
}

export function SalePage() {
  const { organization, organizationId } = useCurrentOrganization();
  const workspace = useLocalWorkspace(organizationId);
  const runtime = useOfflineRuntime();
  const redoKey = runtime?.namespaceKey(organizationId) ?? null;
  // the namespace closes and opens again while the runtime restarts; the page keeps the key it had for this store
  const knownRedoKey = useRef<{
    key: NamespaceKey;
    organizationId: string;
  } | null>(null);
  if (redoKey) {
    knownRedoKey.current = { key: redoKey, organizationId };
  }
  const redoKeyRef = useRef(redoKey);
  redoKeyRef.current =
    redoKey ??
    (knownRedoKey.current?.organizationId === organizationId
      ? knownRedoKey.current.key
      : null);
  const canAdjustStock = hasCapabilityForRole(
    organization.role,
    "inventory:adjust"
  );
  const now = useNow(CLOCK_TICK_MS);
  const [lastPrices, setLastPrices] = useState<RememberedPrices>(() =>
    readLastPrices(browserStorage(), organizationId)
  );
  const [lastPayment, setLastPayment] = useState<RememberedPayment | null>(() =>
    readLastPayment(browserStorage(), organizationId)
  );
  const [{ organizationId: draftReadOrganizationId, read: draftRead }] =
    useState(() => ({
      organizationId,
      read: peekSaleDraft(
        sessionStorageOrNull(),
        organizationId,
        new Date(),
        organization.timezone
      ),
    }));
  useEffect(() => {
    settleSaleDraftRead(
      sessionStorageOrNull(),
      draftReadOrganizationId,
      draftRead
    );
  }, [draftRead, draftReadOrganizationId]);
  const restoredDraft = draftRead.kind === "restored" ? draftRead.draft : null;
  const draftStamps = useSaleDraftStamps(restoredDraft);
  const draftStartedAt = draftStamps.startedAt;
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [firstSaleId, setFirstSaleId] = useState<string | null>(null);
  const [form, setForm] = useState<SaleFormState>(
    () =>
      restoredDraft?.form ??
      applySalePreset(
        createBlankSaleForm(newId),
        salePresetFrom(lastPayment, null)
      )
  );
  const [submission, setSubmission] = useState<SubmissionState>(idleSubmission);
  const submissionRef = useRef(submission);
  submissionRef.current = submission;
  const formRef = useRef(form);
  formRef.current = form;
  // what the screen chose for the person (last sale's payment, "Sem perfil" without profiles): not work
  const presetRef = useRef<SalePreset>(salePresetFrom(lastPayment, null));
  const lastPaymentRef = useRef(lastPayment);
  lastPaymentRef.current = lastPayment;
  const activeProfileCountRef = useRef<number | null>(null);
  /** The payment of the sale just recorded becomes the start of the next one; returns that start. */
  const rememberSentPayment = useCallback((): SalePreset => {
    // the form is still the one that was sent (locked while in flight)
    const sent = paymentOfSentForm(formRef.current);
    if (sent) {
      writeLastPayment(browserStorage(), organizationId, sent);
      setLastPayment(sent);
    }
    const next = salePresetFrom(
      sent ?? lastPaymentRef.current,
      activeProfileCountRef.current
    );
    presetRef.current = next;
    return next;
  }, [organizationId]);
  const blankForm = useCallback(
    (start: SalePreset = presetRef.current) =>
      applySalePreset(createBlankSaleForm(newId), start),
    []
  );
  // Not gated on the submission phase: "confirmed" and "queued" last while the next cart is built, and the recorded
  // sale already leaves a blank form, which is not work.
  useHoldSwap(isSaleFormDirty(form, presetRef.current));
  // Money and stock go to the server whenever it is reachable; only without a
  // connection is the sale kept on this device. The mode is FROZEN while a sale
  // is in flight or locked (outcome unknown): the connection dropping during the
  // request must not swap the catalog, the profiles or the form under a sale
  // that may already be on the server. It follows the connection again once the
  // sale settles.
  const connectionIsDown = workspace !== null && !workspace.online;
  const modeRef = useRef(connectionIsDown);
  modeRef.current = saleModeIsOffline(
    modeRef.current,
    connectionIsDown,
    submission
  );
  const offlineWorkspace =
    modeRef.current && workspace !== null ? workspace : null;
  const offline = offlineWorkspace !== null;
  const [showRequired, setShowRequired] = useState(false);
  const [restoredAttempt] = useState(() =>
    readSaleAttemptState(
      sessionStorageOrNull(),
      organizationId,
      new Date(),
      restoredDraft?.startedAt ?? null
    )
  );
  const attemptRef = useRef<SaleAttempt | null>(
    restoredAttempt?.attempt ?? null
  );
  const rememberAttempt = useCallback(
    (attempt: SaleAttempt | null, unsettled = false, sending = false) => {
      attemptRef.current = attempt;
      // an answer that arrives after "Sair" or a refused session must not put back the copy that was dropped
      if (isSigningOut() || isSessionOver()) {
        return;
      }
      writeSaleAttempt(
        sessionStorageOrNull(),
        organizationId,
        attempt,
        unsettled,
        sending
      );
    },
    [organizationId]
  );
  const readAttemptState = useCallback(
    () =>
      readSaleAttemptState(
        sessionStorageOrNull(),
        organizationId,
        new Date(),
        draftStartedAt.current
      ),
    [organizationId]
  );
  const attemptOutcomeUnknown = useCallback(
    () => readAttemptState()?.outcomeUnknown === true,
    [readAttemptState]
  );
  const attemptUnsettled = useCallback(
    () => readAttemptState()?.unsettled === true,
    [readAttemptState]
  );
  const inFlightRef = useRef<boolean>(false);
  const confirmedRef = useRef<HTMLElement | null>(null);

  const forgetDraft = useCallback(() => {
    draftStamps.reset();
    writeSaleDraft(sessionStorageOrNull(), organizationId, null);
  }, [draftStamps, organizationId]);
  useEffect(() => {
    // after "Sair" or a session refused, the copies were dropped and must not be written again
    if (isSigningOut() || isSessionOver()) {
      return;
    }
    if (!isSaleFormDirty(form, presetRef.current)) {
      forgetDraft();
      return;
    }
    writeSaleDraft(sessionStorageOrNull(), organizationId, {
      form,
      ...draftStamps.stamp(),
    });
  }, [draftStamps, forgetDraft, form, organizationId]);

  const handleProfilesLoaded = useCallback(
    (profiles: PaymentProfileReadModel[]) => {
      const outcomeUnknown = attemptOutcomeUnknown();
      setForm((current) =>
        reconcileProfileReload(current, profiles, outcomeUnknown)
      );
    },
    [attemptOutcomeUnknown]
  );
  const openVariantIds = useCallback(
    () =>
      formRef.current.items
        .map((item) => item.variantId)
        .filter((variantId) => variantId !== ""),
    []
  );
  const catalog = useSaleCatalog(
    organizationId,
    handleProfilesLoaded,
    offlineWorkspace,
    openVariantIds
  );
  const refreshRef = useRef(catalog.refresh);
  refreshRef.current = catalog.refresh;
  const modeApplied = useRef<boolean>(false);
  // held by this screen only, never in the draft: what is kept without a connection is dated now
  const droppedDate = useRef("");
  const replaceCart = useCallback((next: SaleFormState) => {
    droppedDate.current = "";
    setForm(next);
  }, []);
  useEffect(() => {
    // Without a connection the sale is dated now; the date it had goes back with the connection.
    // The mode never changes while a sale is in flight or locked (see above).
    if (offline) {
      const outcomeUnknown = attemptOutcomeUnknown();
      droppedDate.current = formRef.current.occurredAtLocal;
      setForm((current) => formForOfflineSale(current, outcomeUnknown));
    } else {
      const dropped = droppedDate.current;
      setForm((current) => formWithDroppedDate(current, dropped));
    }
    if (modeApplied.current) {
      // the lines on the sale keep the balances of the OTHER source otherwise
      refreshRef.current(
        formRef.current.items
          .map((item) => item.variantId)
          .filter((variantId) => variantId !== "")
      );
    }
    modeApplied.current = true;
  }, [attemptOutcomeUnknown, offline]);
  const localWriter = offlineWorkspace?.stores.writer;
  const localOutbox = offlineWorkspace?.stores.outbox;
  const localSearch = useMemo<LocalSearch | undefined>(() => {
    if (!(localWriter && localOutbox)) {
      return;
    }
    return async (query) => {
      const rows = await readLocalCatalog(localWriter, localOutbox);
      return filterLocalStockEntries(localStockEntries(rows), {
        limit: PICKER_RESULT_LIMIT,
        productStatus: "active",
        query,
      });
    };
  }, [localOutbox, localWriter]);
  const { listPrices, readLines, refresh, resetStock, seedStock } = catalog;
  const covers = useMemo(() => coversOfStock(catalog.stock), [catalog.stock]);

  useEffect(
    () =>
      subscribeSaleSettled((settledOrganization, commandId) => {
        if (
          settledOrganization !== organizationId ||
          inFlightRef.current ||
          attemptRef.current?.commandId !== commandId
        ) {
          return;
        }
        // this screen gave back, from the tab, a cart that another Vender of the page has just recorded
        attemptRef.current = null;
        const blank = blankForm();
        replaceCart(modeRef.current ? formForOfflineSale(blank) : blank);
        setShowRequired(false);
        setDraftNotice(DRAFT_RECORDED_MESSAGE);
        resetStock();
      }),
    [organizationId, replaceCart, resetStock]
  );

  useEffect(() => {
    // set after the mount, so the live region is in the tree before the notice arrives and it is announced
    const redoNotice = openRedoNotice(redoKeyRef.current, restoredDraft);
    setDraftNotice(draftReadMessage(draftRead) ?? redoNotice);
    const readIds = restoredDraft ? draftVariantIds(restoredDraft.form) : [];
    if (readIds.length === 0) {
      return;
    }
    let mounted = true;
    readLines(readIds, () => mounted)
      .then((entries) => {
        if (!(mounted && entries)) {
          return;
        }
        if (isFormLocked(submissionRef.current)) {
          // confirmed during the read: the cart on its way is not changed under it
          return;
        }
        const spareId = newId();
        const outcomeUnknown = restoredAttempt?.outcomeUnknown === true;
        const refreshed = refreshRestoredItems(
          formRef.current,
          readIds,
          entries,
          () => spareId,
          outcomeUnknown
        );
        // no sentence does not mean no change: a new name has none
        setForm(
          (current) =>
            refreshRestoredItems(
              current,
              readIds,
              entries,
              () => spareId,
              outcomeUnknown
            ).form
        );
        const message = refreshedDraftMessage(refreshed);
        if (message === null) {
          return;
        }
        const redoNoticeNow = openRedoNotice(redoKeyRef.current, restoredDraft);
        setDraftNotice(redoNoticeNow ? `${redoNoticeNow} ${message}` : message);
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
    // once, for the cart that came back with the mount
  }, [draftRead, organizationId, readLines, restoredAttempt, restoredDraft]);

  useEffect(() => {
    // the queue namespace may open after the page did: the redo it names is only known from then on
    const redoNotice = openRedoNotice(redoKey, {
      startedAt: draftStartedAt.current,
    });
    if (redoNotice) {
      setDraftNotice((current) => current ?? redoNotice);
    }
  }, [redoKey]);

  const activeProfiles = useMemo(
    () => (catalog.profiles.status === "ready" ? catalog.profiles.value : []),
    [catalog.profiles]
  );
  const profilesReady = catalog.profiles.status === "ready";
  const profilesFailed = catalog.profiles.status === "error";
  const profilesState = profilesView(catalog.profiles);
  const activeProfileCount = activeCount(catalog.profiles);
  activeProfileCountRef.current = activeProfileCount;
  const preset = useMemo(
    () => salePresetFrom(lastPayment, activeProfileCount),
    [activeProfileCount, lastPayment]
  );
  presetRef.current = preset;
  const evaluation = useMemo(
    () =>
      evaluateSaleForm(
        form,
        {
          profiles: activeProfiles,
          profilesFailed,
          profilesReady,
          stock: catalog.stock,
        },
        { now, showRequired }
      ),
    [
      activeProfiles,
      catalog.stock,
      form,
      now,
      profilesFailed,
      profilesReady,
      showRequired,
    ]
  );

  useEffect(() => {
    if (submission.phase === "confirmed" || submission.phase === "queued") {
      confirmedRef.current?.focus();
    }
  }, [submission.phase]);

  const handleRefresh = useCallback(() => {
    refresh(
      form.items
        .map((item) => item.variantId)
        .filter((variantId) => variantId !== "")
    );
  }, [form.items, refresh]);

  const editForm = useCallback(
    (edit: (current: SaleFormState) => SaleFormState) =>
      setForm((current) => editSaleForm(submission, current, edit)),
    [submission]
  );
  const editByPerson = useCallback(
    (edit: (current: SaleFormState) => SaleFormState) => {
      if (!isFormLocked(submission)) {
        draftStamps.markEdited();
      }
      editForm(edit);
    },
    [draftStamps, editForm, submission]
  );
  const appliedPresetRef = useRef<SalePreset | null>(null);
  useEffect(() => {
    // the profiles were read: a store without an active one starts on "Sem perfil"; only empty choices are filled,
    // and what an earlier preset filled in is taken back when this one no longer offers it
    const previous = appliedPresetRef.current ?? preset;
    appliedPresetRef.current = preset;
    editForm((current) =>
      applySalePreset(withdrawSalePreset(current, previous, preset), preset)
    );
  }, [editForm, preset]);
  const [keptPriceNotice, setKeptPriceNotice] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const setKeptNotice = useCallback((draftId: string, kept: boolean) => {
    setKeptPriceNotice((current) => {
      if (current.has(draftId) === kept) {
        return current;
      }
      const next = new Set(current);
      if (kept) {
        next.add(draftId);
      } else {
        next.delete(draftId);
      }
      return next;
    });
  }, []);
  const handleItemChange = useCallback(
    (draftId: string, changes: Partial<ItemDraft>) => {
      if ("chargedUnitPrice" in changes || "listedUnitPrice" in changes) {
        setKeptNotice(draftId, false);
      }
      editByPerson((current) => updateItem(current, draftId, changes));
    },
    [editByPerson, setKeptNotice]
  );
  const handlePickVariant = useCallback(
    (draftId: string, entry: InventoryBalanceEntryReadModel) => {
      seedStock([entry]);
      const suggestion = suggestPrices(
        lastPrices,
        entry.variantId,
        entry.listPrice
      );
      const item = form.items.find(
        (candidate) => candidate.draftId === draftId
      );
      const swapping =
        item !== undefined &&
        item.variantId !== "" &&
        item.variantId !== entry.variantId;
      let prices: Pick<
        ItemDraft,
        "chargedUnitPrice" | "listedUnitPrice"
      > | null = null;
      if (item && swapping) {
        const swapped = pricesForVariantChange(
          item,
          suggestPrices(
            lastPrices,
            item.variantId,
            listPrices.current.get(item.variantId) ?? null
          ),
          suggestion
        );
        prices = swapped;
        setKeptNotice(draftId, swapped.keptTyped);
      } else if (item) {
        prices = withSuggestedPrices(item, suggestion);
      }
      editByPerson((current) =>
        updateItem(current, draftId, {
          ...itemChangesForEntry(entry),
          ...(prices
            ? {
                chargedUnitPrice: prices.chargedUnitPrice,
                listedUnitPrice: prices.listedUnitPrice,
              }
            : {}),
        })
      );
      focusLater(() =>
        document.getElementById(`${saleItemPrefix(draftId)}-quantity`)?.focus()
      );
    },
    [editByPerson, form.items, lastPrices, listPrices, seedStock, setKeptNotice]
  );
  const handleAddItem = useCallback(() => {
    const draftId = newId();
    editByPerson((current) => addItem(current, draftId));
    focusLater(() =>
      document.getElementById(saleItemSearchId(draftId))?.focus()
    );
  }, [editByPerson]);
  const handleRemoveItem = useCallback(
    (draftId: string) => {
      const firstLeft = form.items.find((item) => item.draftId !== draftId);
      editByPerson((current) => removeItem(current, draftId));
      focusLater(() =>
        (
          document.getElementById(ADD_ITEM_BUTTON_ID) ??
          document.getElementById(saleItemSearchId(firstLeft?.draftId ?? ""))
        )?.focus()
      );
    },
    [editByPerson, form.items]
  );
  const handleAddAdjustment = useCallback(() => {
    const draftId = newId();
    editByPerson((current) => addAdjustment(current, draftId));
    focusLater(() =>
      document.getElementById(`sale-adjustment-${draftId}-kind`)?.focus()
    );
  }, [editByPerson]);
  const handleAdjustmentChange = useCallback(
    (draftId: string, changes: Partial<Omit<AdjustmentDraft, "draftId">>) =>
      editByPerson((current) => updateAdjustment(current, draftId, changes)),
    [editByPerson]
  );
  const handleRemoveAdjustment = useCallback(
    (draftId: string) =>
      editByPerson((current) => removeAdjustment(current, draftId)),
    [editByPerson]
  );
  const handleDateChange = useCallback(
    (value: string) => editByPerson((current) => editSaleDate(current, value)),
    [editByPerson]
  );
  const handleMethodChange = useCallback(
    (value: string) =>
      editByPerson((current) =>
        selectPaymentMethod(current, value as SaleMethod | "")
      ),
    [editByPerson]
  );
  const handleInstallmentsChange = useCallback(
    (value: string) =>
      editByPerson((current) =>
        updatePayment(current, { installments: value })
      ),
    [editByPerson]
  );
  const handlePlanChange = useCallback(
    (value: string) =>
      editByPerson((current) =>
        updatePayment(current, {
          installmentPlan: value as "" | "issuer" | "merchant",
        })
      ),
    [editByPerson]
  );
  const handleAnticipationChange = useCallback(
    (checked: boolean) =>
      editByPerson((current) =>
        updatePayment(current, { anticipationRequested: checked })
      ),
    [editByPerson]
  );
  const handleProfileChange = useCallback(
    (value: string) =>
      editByPerson((current) =>
        selectProfileChoice(current, value, activeProfiles)
      ),
    [activeProfiles, editByPerson]
  );
  const handleAcknowledgeReview = useCallback(
    () =>
      editByPerson((current) =>
        acknowledgeProfileReview(current, activeProfiles)
      ),
    [activeProfiles, editByPerson]
  );

  const { totalDue } = evaluation;
  const splitHandlers = useMemo<SplitHandlers>(
    () => ({
      onAcknowledgeSecondReview: () =>
        editByPerson((current) =>
          acknowledgeSecondProfileReview(current, activeProfiles)
        ),
      onAction: (cents) =>
        editByPerson((current) =>
          applySplitAction(current, { amount: cents }, totalDue)
        ),
      onEnd: () => {
        editByPerson((current) => endSplit(current));
        focusLater(() =>
          document
            .querySelector<HTMLElement>('#sale-method [role="radio"]')
            ?.focus()
        );
      },
      onFirstAmountChange: (value) =>
        editByPerson((current) => setFirstPartAmount(current, value, totalDue)),
      onSecondAmountChange: (value) =>
        editByPerson((current) =>
          setSecondPartAmount(current, value, totalDue)
        ),
      onSecondAnticipationChange: (checked) =>
        editByPerson((current) =>
          updateSecondPayment(current, { anticipationRequested: checked })
        ),
      onSecondInstallmentPlanChange: (value) =>
        editByPerson((current) =>
          updateSecondPayment(current, {
            installmentPlan: value as "" | "issuer" | "merchant",
          })
        ),
      onSecondInstallmentsChange: (value) =>
        editByPerson((current) =>
          updateSecondPayment(current, { installments: value })
        ),
      onSecondMethodChange: (value) =>
        editByPerson((current) =>
          selectSecondPaymentMethod(current, value as SaleMethod | "")
        ),
      onSecondProfileChange: (value) =>
        editByPerson((current) =>
          selectSecondProfileChoice(current, value, activeProfiles)
        ),
      onStart: () => {
        editByPerson((current) => startSplit(current));
        focusLater(() =>
          document.getElementById("sale-part-1-amount")?.focus()
        );
      },
    }),
    [activeProfiles, editByPerson, totalDue]
  );

  /** What the page does once a confirmation settled, on the server or on the device. */
  const applyOutcome = useCallback(
    (
      outcome: ConfirmationOutcome,
      device: { runtime: OfflineRuntime; stores: RuntimeContext } | null
    ) => {
      const sentCommandId = attemptRef.current?.commandId ?? null;
      const sentDraftStartedAt = draftStartedAt.current;
      rememberAttempt(outcome.attempt, outcome.submission.phase === "locked");
      if (outcome.prices) {
        const remembered = mergeLastPrices(
          lastPrices,
          outcome.prices.lines,
          outcome.prices.day
        );
        setLastPrices(remembered);
        writeLastPrices(browserStorage(), organizationId, remembered);
      }
      if (outcome.completed) {
        // also when the person left Vender while it was sent: a recorded sale never comes back as a draft
        forgetDraft();
        const redone =
          sentCommandId !== null &&
          redoKeyRef.current !== null &&
          finishSaleRedo(
            browserStorage(),
            redoKeyRef.current,
            sentDraftStartedAt,
            sentCommandId
          );
        setDraftNotice(redone ? REDO_DONE_NOTICE : null);
        if (sentCommandId) {
          announceSaleSettled(organizationId, sentCommandId);
        }
        if (device === null) {
          setFirstSaleId(firstSaleIdOf(organizationId, outcome.submission));
        } else {
          deviceSaleKept(organizationId);
        }
      }
      setSubmission(outcome.submission);
      if (!outcome.completed) {
        return;
      }
      const blank = blankForm(rememberSentPayment());
      // by the mode the screen is in now
      replaceCart(offline ? formForOfflineSale(blank) : blank);
      setShowRequired(false);
      resetStock();
      if (device) {
        device.runtime.localDataChanged();
        device.runtime.refreshCounts().catch(() => undefined);
        // sends it now when the connection came back since the render
        device.runtime.syncNow().catch(() => undefined);
      }
    },
    [
      blankForm,
      rememberSentPayment,
      forgetDraft,
      lastPrices,
      offline,
      organizationId,
      rememberAttempt,
      replaceCart,
      resetStock,
    ]
  );

  /** Tries the confirmation (on the server, or on the device when offline) and applies its outcome. */
  const settleConfirmation = useCallback(
    async (prepared: PreparedOk) => {
      // Read again at the click: the connection may have changed since the render.
      const stores = offlineWorkspace?.runtime.context() ?? null;
      if (offlineWorkspace && stores) {
        applyOutcome(
          await confirmOnDevice(prepared, stores, itemLabels(form.items)),
          { runtime: offlineWorkspace.runtime, stores }
        );
        return;
      }
      const outcome = await confirmOnServer(prepared);
      // with no answer the server may have the sale all the same
      if (outcome.completed || outcome.submission.phase === "locked") {
        invalidatePreviousWindow(
          browserStorage(),
          organizationId,
          outcome.prices?.day ??
            calendarDayInTimezone(
              new Date(prepared.request.occurredAt),
              organization.timezone
            )
        );
      }
      applyOutcome(
        {
          ...outcome,
          submission: describePartRefusal(
            describeStockRefusal(outcome.submission, {
              canAdjustStock,
              items: prepared.request.items,
              labels: itemLabels(form.items),
              stock: catalog.stock,
            }),
            prepared.request.payments?.length ?? 1
          ),
        },
        null
      );
    },
    [
      applyOutcome,
      canAdjustStock,
      catalog.stock,
      form.items,
      offlineWorkspace,
      organization.timezone,
      organizationId,
    ]
  );

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (inFlightRef.current) {
        return;
      }
      setShowRequired(true);
      // The clock is read at the click, not taken from the last render.
      const submittedAt = new Date();
      const fresh = evaluateSaleForm(
        form,
        {
          profiles: activeProfiles,
          profilesFailed,
          profilesReady,
          stock: catalog.stock,
        },
        { now: submittedAt, showRequired: true }
      );
      const { body } = fresh;
      if (body === null || !canStartSubmission(submission, fresh)) {
        const mismatchKey = fresh.split?.mismatchKey ?? null;
        focusFirstInvalidField(
          mismatchKey !== null && mismatchKey === fresh.firstIssueKey
        );
        return;
      }
      const prepared = prepareConfirmation({
        attemptUnsettled: attemptUnsettled(),
        body,
        createId: newId,
        now: submittedAt,
        occurredAtOverride: fresh.occurredAtOverride,
        organizationId,
        previousAttempt: attemptRef.current,
      });
      if (!prepared.ok) {
        setSubmission(rejectSubmission(prepared.message));
        return;
      }
      rememberAttempt(prepared.attempt, true, true);
      inFlightRef.current = true;
      setSubmission(startSubmission(submission));
      try {
        await settleConfirmation(prepared);
      } finally {
        inFlightRef.current = false;
      }
    },
    [
      activeProfiles,
      attemptUnsettled,
      catalog.stock,
      form,
      organizationId,
      profilesFailed,
      profilesReady,
      rememberAttempt,
      settleConfirmation,
      submission,
    ]
  );
  const keepLockedAllowed =
    workspace !== null &&
    canKeepLockedSaleOnDevice(submission, attemptRef.current, evaluation);
  /**
   * An unknown outcome on the server, moved to the device as the SAME sale
   * (same command ID and payload). If the device cannot keep it, the sale stays
   * locked as it was: it is never unlocked for editing, which could record it twice.
   */
  const handleKeepLocked = useCallback(async () => {
    const stores = workspace?.runtime.context() ?? null;
    if (!(workspace && stores) || inFlightRef.current) {
      return;
    }
    const clickedAt = new Date();
    const fresh = evaluateSaleForm(
      form,
      {
        profiles: activeProfiles,
        profilesFailed,
        profilesReady,
        stock: catalog.stock,
      },
      { now: clickedAt, showRequired: true }
    );
    const { body } = fresh;
    if (
      body === null ||
      !canKeepLockedSaleOnDevice(submission, attemptRef.current, fresh)
    ) {
      return;
    }
    const prepared = prepareConfirmation({
      attemptUnsettled: attemptUnsettled(),
      body,
      createId: newId,
      now: clickedAt,
      occurredAtOverride: null,
      organizationId,
      previousAttempt: attemptRef.current,
    });
    if (!prepared.ok || prepared.attempt !== attemptRef.current) {
      return;
    }
    const before = submission;
    inFlightRef.current = true;
    setSubmission(startSubmission(before));
    try {
      const outcome = await confirmOnDevice(
        prepared,
        stores,
        itemLabels(form.items)
      );
      if (outcome.completed) {
        applyOutcome(outcome, { runtime: workspace.runtime, stores });
      } else if (before.phase === "locked") {
        // still locked, never unlocked for editing; the reason it could not be kept is said
        setSubmission(lockedAfterKeepFailure(before, outcome.submission));
      } else {
        setSubmission(before);
      }
    } finally {
      inFlightRef.current = false;
    }
  }, [
    activeProfiles,
    applyOutcome,
    attemptUnsettled,
    catalog.stock,
    form,
    organizationId,
    profilesFailed,
    profilesReady,
    submission,
    workspace,
  ]);
  const handleKeepLockedEvent = useCallback(() => {
    handleKeepLocked().catch(() => undefined);
  }, [handleKeepLocked]);

  const handleDiscardRequest = useCallback(
    () => setSubmission((current) => requestDiscard(current)),
    []
  );
  const handleDiscardCancel = useCallback(
    () => setSubmission((current) => cancelDiscard(current)),
    []
  );
  const handleDiscardConfirm = useCallback(() => {
    const discarded = discardLockedSale(submission, newId);
    if (discarded === null) {
      return;
    }
    rememberAttempt(discarded.attempt);
    const blank = applySalePreset(discarded.form, presetRef.current);
    replaceCart(blank);
    setSubmission(discarded.submission);
    setShowRequired(false);
    resetStock();
    focusLater(() =>
      document
        .getElementById(saleItemSearchId(blank.items[0]?.draftId ?? ""))
        ?.focus()
    );
  }, [rememberAttempt, replaceCart, resetStock, submission]);
  const handleClearSale = useCallback(() => {
    if (isFormLocked(submission)) {
      return;
    }
    const blank = blankForm();
    const next = offline ? formForOfflineSale(blank) : blank;
    // the attempt stays: after a lost answer the same cart typed again must reach the sale the server may have
    forgetDraft();
    replaceCart(next);
    setSubmission((current) =>
      current.phase === "failed" ? idleSubmission : current
    );
    setShowRequired(false);
    setDraftNotice(null);
    resetStock();
    focusLater(() =>
      document
        .getElementById(saleItemSearchId(next.items[0]?.draftId ?? ""))
        ?.focus()
    );
  }, [forgetDraft, offline, replaceCart, resetStock, submission]);
  const handleSubmitEvent = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      handleSubmit(event).catch(() => undefined);
    },
    [handleSubmit]
  );

  const locked = isFormLocked(submission);
  const profileOptions = optionsOf(profilesState);
  const { summary } = evaluation;
  const summaryLines = new Map(
    (summary?.lines ?? []).map((line) => [line.draftId, line])
  );
  const itemCount = form.items.length;
  const chosen = chosenSaleCount(form);
  const newDayNotice =
    isSaleFormDirty(form, preset) && !locked
      ? draftNewDayNotice({
          dateEmpty: form.occurredAtLocal === "",
          now,
          offline,
          startedAt: draftStartedAt.current,
          timezone: organization.timezone,
        })
      : null;
  return (
    <div className="@container/sale grid gap-4">
      <ScreenTitle>Nova venda</ScreenTitle>
      <SaleDraftBar
        canClear={!locked}
        count={chosen}
        newDayNotice={newDayNotice}
        notice={draftNotice}
        onClear={handleClearSale}
        open={isSaleFormDirty(form, preset)}
      />
      {offline ? <OfflineSaleNotice /> : null}
      <SavedSalesCard
        justSaved={submission.phase === "queued" ? submission.sale : null}
        panelRef={submission.phase === "queued" ? confirmedRef : undefined}
        workspace={workspace}
      />
      {submission.phase === "confirmed" ? (
        <ConfirmedSalePanel
          firstSale={firstSaleId === submission.sale.saleId}
          key={submission.sale.saleId}
          organizationId={organizationId}
          panelRef={confirmedRef}
          sale={submission.sale}
        />
      ) : null}
      {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: nothing is operated by a key here: the Enter of a field is cancelled before it submits the form */}
      <form
        aria-label="Nova venda"
        className="flex @[44rem]/sale:grid @[44rem]/sale:grid-cols-[minmax(24rem,1fr)_minmax(19rem,22rem)] flex-col @[44rem]/sale:items-start gap-4"
        data-sale-form=""
        noValidate
        onKeyDown={keepEnterInField}
        onSubmit={handleSubmitEvent}
      >
        <div className="grid min-w-0 gap-4">
          <Block aria-labelledby="sale-items-title" className="gap-4">
            <BlockHeader
              action={
                <RefreshButton
                  disabled={locked}
                  object="estoque e perfis"
                  onClick={handleRefresh}
                />
              }
              aside={<ItemsCount count={chosen} />}
              id="sale-items-title"
              title="Itens"
            />
            <BlockPanel>
              <fieldset className="grid min-w-0 gap-4" disabled={locked}>
                {form.items.map((item, index) => (
                  <ItemEditor
                    canAdjustStock={canAdjustStock}
                    canRemove={form.items.length > 1}
                    cover={covers[item.variantId]}
                    errors={evaluation.errors}
                    index={index}
                    item={item}
                    key={item.draftId}
                    localSearch={localSearch}
                    onChange={handleItemChange}
                    onPick={handlePickVariant}
                    onRemove={handleRemoveItem}
                    organizationId={organizationId}
                    otherLinesQuantity={otherLinesQuantity(form.items, item)}
                    priceHint={
                      keptPriceNotice.has(item.draftId)
                        ? KEPT_PRICE_NOTICE
                        : suggestionHint(lastPrices, item)
                    }
                    stock={catalog.stock}
                    stockWarning={evaluation.stockWarnings[item.draftId]}
                    summaryLine={summaryLines.get(item.draftId)}
                  />
                ))}
                <AddItemButton
                  chosen={chosen.lines}
                  onAdd={handleAddItem}
                  total={itemCount}
                />
              </fieldset>
            </BlockPanel>
          </Block>
          <PaymentSection
            disabled={locked}
            errors={evaluation.errors}
            form={form}
            offline={offline}
            onAcknowledgeReview={handleAcknowledgeReview}
            onAddAdjustment={handleAddAdjustment}
            onAdjustmentChange={handleAdjustmentChange}
            onAnticipationChange={handleAnticipationChange}
            onDateChange={handleDateChange}
            onInstallmentPlanChange={handlePlanChange}
            onInstallmentsChange={handleInstallmentsChange}
            onMethodChange={handleMethodChange}
            onProfileChange={handleProfileChange}
            onRemoveAdjustment={handleRemoveAdjustment}
            onRetry={handleRefresh}
            profileOptions={profileOptions}
            profilesView={profilesState}
            singlePaymentText={methodHint(lastPayment, form, preset)}
            split={{
              blocker: splitStartBlocker(totalDue),
              evaluation: evaluation.split,
              handlers: splitHandlers,
            }}
            timezone={organization.timezone}
          />
        </div>
        <SummaryPanel
          empty={chosen.lines === 0}
          errors={evaluation.errors}
          evaluation={evaluation}
          offline={offline}
          onDiscardCancel={handleDiscardCancel}
          onDiscardConfirm={handleDiscardConfirm}
          onDiscardRequest={handleDiscardRequest}
          onKeepOnDevice={keepLockedAllowed ? handleKeepLockedEvent : undefined}
          onRefresh={handleRefresh}
          showRequired={showRequired}
          submission={submission}
          summary={summary}
        />
        <SubmitBar
          balance={evaluation.split?.balance ?? null}
          empty={chosen.lines === 0}
          offline={offline}
          submission={submission}
          summary={summary}
        />
      </form>
    </div>
  );
}
