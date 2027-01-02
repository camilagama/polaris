import type { CustomerReadModel } from "@polaris/contracts";
import { hasCapabilityForRole } from "@polaris/domain/authorization/capabilities";
import {
  type FormEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { LoadErrorNotice } from "../catalog/products-page-parts";
import { shownListCount } from "../catalog/list-page-model";
import { SegmentedFilter } from "@/ui/segmented-filter";
import {
  browserConnection,
  useConnectionReturn,
  workerAnswers,
} from "../lib/browser-connection";
import { focusLater } from "../lib/focus";
import { joinReread } from "../lib/join-reread";
import { formatQuantity } from "../lib/format";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { useCurrentOrganization } from "../lib/current-organization";
import { useListReturn, useScrollBackOnce } from "../lib/list-return";
import type { ListOpening } from "../lib/list-return-storage";
import { useStoreToday } from "../lib/use-store-today";
import { orpcClient } from "../lib/orpc";
import {
  isDirectWriteInDoubt,
  rpcErrorCode,
  plainReadErrorMessage,
} from "../lib/rpc-error";
import { readWithRetry } from "../lib/read-with-retry";
import { isDraftChanged, useHoldSwap } from "../lib/unsent-work";
import {
  createOfflineCustomer,
  type PendingCustomer,
  pendingCustomers,
} from "../offline/customer-create";
import {
  overlayPendingCustomerEdits,
  type PendingCustomerUpdate,
  pendingCustomerUpdates,
  updateOfflineCustomer,
} from "../offline/customer-update";
import { useLocalWorkspace } from "../offline/runtime/use-local-workspace";
import {
  type CustomerDraft,
  draftOfCustomer,
  emptyCustomerDraft,
  isCustomerDraftChanged,
  SAME_CUSTOMER_FIELDS,
} from "./customer-draft";
import { CustomerForm } from "./customer-form";
import { CustomerList } from "./customer-list";
import {
  type CustomerAction,
  type CustomerFailure,
  type CustomerListStatus,
  conflictMessage,
  customerDraftFromSearch,
  customerErrorMessage,
  editedCustomerNotice,
  filterCustomers,
  lockedReasonFor,
  newCustomerSubject,
  STATUS_OPTIONS,
} from "./customers-model";
import { listLocalCustomers } from "./local-customers";
import {
  findDuplicateCustomers,
  keepLocalRow,
  useCustomerSave,
} from "./use-customer-save";
import { navigateInApp } from "../app-shell/address";
import { OfflineNotice } from "../app-shell/offline-notice";
import { PageLoading } from "../app-shell/page-loading";
import { rememberCustomerPurchases } from "../sales/history-return";
import { sessionStorageOrNull } from "../sales/sale-attempt-storage";
import {
  CustomerImportSlot,
  CustomerSearch,
  CustomersHeader,
  useCustomerImportDialog,
} from "./customers-page-parts";
import { ResultNotice } from "@/ui/result-notice";
import { useFeedbackFocus } from "@/ui/use-feedback-focus";
import {
  undoIsStale,
  useDropRestoredUndo,
} from "../lib/use-drop-restored-undo";

const CUSTOMER_NOUN = ["cliente", "clientes"] as const;
const OFFLINE_NOTICE_ID = "customers-offline-notice";
const SAVED_ON_DEVICE = "Salvo neste aparelho. Envia quando a conexão voltar.";
const IMPORT_NEEDS_CONNECTION = "Importar planilha precisa de conexão.";
const IMPORT_LOAD_FAILED =
  "Não foi possível abrir a importação. Recarregue a página e tente novamente.";

function importedNotice(entered: number): string | null {
  if (entered === 0) {
    return null;
  }
  return `${formatQuantity(entered)} ${entered === 1 ? "cliente criado" : "clientes criados"} pela planilha.`;
}

/** What the success notice offers beside its sentence: one thing at most, which leaves with the sentence. */
type NoticeOffer =
  | { kind: "another" }
  | { kind: "undo"; customer: CustomerReadModel };

interface RereadVersion {
  id: string;
  version: number;
}

/** A new customer's form: what it holds and what it opened with, to tell apart what the person typed. */
interface NewForm {
  draft: CustomerDraft;
  start: CustomerDraft;
}

interface KeptEdit {
  customer: CustomerReadModel;
  draft: CustomerDraft;
}

const BLANK_NEW_FORM: NewForm = {
  draft: emptyCustomerDraft,
  start: emptyCustomerDraft,
};

function versionToSend(
  reread: RereadVersion | null,
  customer: CustomerReadModel
): number {
  return reread?.id === customer.id ? reread.version : customer.version;
}

function offeredUndo(offer: NoticeOffer | null): CustomerReadModel | null {
  return offer?.kind === "undo" ? offer.customer : null;
}

function offerProps(
  offer: NoticeOffer | null,
  onAnother: () => void,
  onUndo: (customer: CustomerReadModel) => void
) {
  switch (offer?.kind) {
    case "another":
      return {
        noticeAction: { label: "Cadastrar outro", onClick: onAnother },
      };
    case "undo":
      return { onUndo: () => onUndo(offer.customer) };
    default:
      return {};
  }
}

/** Only an edit reads the list again on a conflict, so only an edit can tell whether that read happened. */
function saveFailureText(
  caughtError: unknown,
  action: CustomerFailure,
  isEdit: boolean,
  read: boolean
): string {
  if (isEdit) {
    return conflictMessage(caughtError, action, read);
  }
  return customerErrorMessage(caughtError, action);
}

interface ListFocusState {
  acting: boolean;
  listIsShown: boolean;
  loadFailed: boolean;
}

function useListFocus({ acting, listIsShown, loadFailed }: ListFocusState) {
  const retryFocus = useFocusTitleWhenGone<HTMLHeadingElement>(loadFailed);
  // the rows also leave for the skeleton of a reread; during an action the focus is headed to the notice
  const listFocus = useFocusTitleWhenGone(
    listIsShown || acting,
    retryFocus.title
  );
  return { listFocus, retryFocus };
}

export function CustomersPage() {
  const { organizationId } = useCurrentOrganization();
  const { opening, remember, rememberOnLink } = useListReturn(
    "customers",
    organizationId
  );
  // only a step back to a list that was left waits, for the server to say who is signed in
  if (opening === undefined) {
    return <PageLoading />;
  }
  return (
    <CustomersScreen
      opening={opening}
      remember={remember}
      rememberOnLink={rememberOnLink}
    />
  );
}

type CustomersScreenProps = Pick<
  ReturnType<typeof useListReturn>,
  "remember" | "rememberOnLink"
> & { opening: ListOpening | null };

function CustomersScreen({
  opening,
  remember,
  rememberOnLink,
}: CustomersScreenProps) {
  const { organization, organizationId } = useCurrentOrganization();
  const today = useStoreToday(organization.timezone);
  const workspace = useLocalWorkspace(organizationId);
  const [syncStates, setSyncStates] = useState<
    ReadonlyMap<string, PendingCustomer>
  >(new Map());
  const [updateStates, setUpdateStates] = useState<
    ReadonlyMap<string, PendingCustomerUpdate>
  >(new Map());
  const [status, setStatus] = useState<CustomerListStatus>(
    opening?.filter === "archived" ? "archived" : "active"
  );
  const [customers, setCustomers] = useState<CustomerReadModel[]>([]);
  const [query, setQuery] = useState(opening?.query ?? "");
  const [draft, setDraft] = useState<CustomerDraft>(emptyCustomerDraft);
  // what a new customer's form opened with (empty, or the search): only what differs from it was typed by the person
  const [start, setStart] = useState<CustomerDraft>(emptyCustomerDraft);
  const [editingCustomer, setEditingCustomer] =
    useState<CustomerReadModel | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeOffer, setNoticeOffer] = useState<NoticeOffer | null>(null);
  // the form is a dialog: it opens for a new customer or for an edit, and the draft is only cleared once it has closed
  const [formOpen, setFormOpen] = useState(false);
  const customerLoadSequence = useRef(0);
  const newestLoad = useRef<{
    read: Promise<boolean>;
    sequence: number;
  } | null>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const newButtonRef = useRef<HTMLButtonElement>(null);
  const importButtonRef = useRef<HTMLButtonElement>(null);
  // where the focus goes back to when the form closes without a message to read: what opened it
  const originRef = useRef<() => HTMLElement | null>(() => null);
  // what Esc or "Fechar" left typed: the new customer and the edit have a slot each, so neither replaces the other
  const [keptNew, setKeptNew] = useState<NewForm | null>(null);
  const [keptEdit, setKeptEdit] = useState<KeptEdit | null>(null);
  // the customer's version as the reread of its own conflict brought it: the next save of it sends this one
  const rereadVersionOfRef = useRef<RereadVersion | null>(null);
  // the state only changes on a later render, and a conflict needs the rows of its reread as soon as it ends
  const serverRowsRef = useRef<CustomerReadModel[]>([]);
  const noticeRef = useRef<string | null>(null);
  const hasTypedWork = editingCustomer
    ? isCustomerDraftChanged(draft, editingCustomer)
    : isDraftChanged(draft, start) && isCustomerDraftChanged(draft, null);
  useHoldSwap(hasTypedWork || keptNew !== null || keptEdit !== null);
  const {
    contactError,
    duplicateMatches,
    saveCustomer: checkAndSave,
    setContactError,
    setDuplicateMatches,
  } = useCustomerSave(draft);

  const showNewForm = useCallback((next: NewForm) => {
    setEditingCustomer(null);
    setStart(next.start);
    setDraft(next.draft);
  }, []);

  const showNotice = useCallback(
    (text: string | null, offer: NoticeOffer | null = null) => {
      setNotice(text);
      setNoticeOffer(offer);
    },
    []
  );

  /**
   * What an action ended with is said at the top of the screen, and the focus goes there: the form, the menu or the
   * confirmation the person was in is gone or far away. The effect runs after the render that draws the message.
   */
  const focusFeedback = useFeedbackFocus(feedbackRef);
  const listIsShown = !(isLoading || loadError);
  const { listFocus, retryFocus } = useListFocus({
    acting: pendingAction !== null,
    listIsShown,
    loadFailed: loadError !== null,
  });

  /**
   * False only when no read of the list concluded for the screen: a read overtaken by a newer one answers with the
   * newer one's result, and with false when nothing took its place (the screen left or the tab changed meanwhile).
   */
  const readCustomers = useCallback(
    async (
      targetOrganizationId: string,
      targetStatus: CustomerListStatus
    ): Promise<boolean> => {
      customerLoadSequence.current += 1;
      const requestSequence = customerLoadSequence.current;
      setIsLoading(true);
      setLoadError(null);
      setCustomers([]);
      try {
        const result = await readWithRetry(
          (signal) =>
            orpcClient.customer.list(
              { organizationId: targetOrganizationId, status: targetStatus },
              { signal }
            ),
          { isCurrent: () => requestSequence === customerLoadSequence.current }
        );
        if (requestSequence === customerLoadSequence.current) {
          serverRowsRef.current = result.customers;
          setCustomers(result.customers);
          return true;
        }
      } catch (caughtError) {
        if (requestSequence === customerLoadSequence.current) {
          setLoadError(customerErrorMessage(caughtError, "load"));
          return false;
        }
      } finally {
        if (requestSequence === customerLoadSequence.current) {
          setIsLoading(false);
        }
      }
      const newest = newestLoad.current;
      return newest !== null && newest.sequence !== requestSequence
        ? newest.read
        : false;
    },
    []
  );
  const loadCustomers = useCallback(
    (
      targetOrganizationId: string,
      targetStatus: CustomerListStatus
    ): Promise<boolean> => {
      const read = readCustomers(targetOrganizationId, targetStatus);
      newestLoad.current = { read, sequence: customerLoadSequence.current };
      return read;
    },
    [readCustomers]
  );

  const usesLocalRows = workspace !== null;
  useEffect(() => {
    if (usesLocalRows) {
      return;
    }
    loadCustomers(organizationId, status);
    return () => {
      customerLoadSequence.current += 1;
      newestLoad.current = null;
    };
  }, [loadCustomers, organizationId, status, usesLocalRows]);

  // With the offline runtime ready the list comes from this device, and is read
  // again whenever the runtime says the local rows may have changed.
  useEffect(() => {
    if (!workspace) {
      return;
    }
    let cancelled = false;
    const { outbox, writer } = workspace.stores;
    Promise.all([
      writer.rows("customers"),
      pendingCustomers(outbox),
      pendingCustomerUpdates(outbox),
      outbox.snapshot(),
    ])
      .then(([rows, pending, updates, snapshot]) => {
        if (cancelled) {
          return;
        }
        // an edit still waiting is shown over the server's row (never written into it)
        setCustomers(
          listLocalCustomers(
            overlayPendingCustomerEdits(rows, snapshot.commands),
            organizationId,
            status
          )
        );
        setSyncStates(new Map(pending.map((item) => [item.customerId, item])));
        setUpdateStates(
          new Map(updates.map((item) => [item.customerId, item]))
        );
        setLoadError(null);
        setIsLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          // an aborted IndexedDB read looks like a lost connection to `readErrorMessage`
          setLoadError(plainReadErrorMessage("os clientes"));
          setIsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [workspace, organizationId, status]);

  /** Shows the change: the local rows are read again, or the server's list is. False when no read of the server's list concluded for the screen. */
  const refreshList = useCallback(async (): Promise<boolean> => {
    if (workspace) {
      await workspace.runtime.refreshCounts();
      workspace.runtime.localDataChanged();
      return true;
    }
    return await loadCustomers(organizationId, status);
  }, [loadCustomers, organizationId, status, workspace]);
  const latestRefreshList = useRef(refreshList);
  latestRefreshList.current = refreshList;

  /**
   * A write in doubt (`isDirectWriteInDoubt`) may be saved while the list does not show it: the list is read again
   * at once when the Worker still answers, or when the connection returns. Never the write itself.
   * The refresh is the latest one (read after the probe): the tab or the store may have changed meanwhile. With the
   * offline runtime on, the list is the device's copy, so the copy catches up with the server first.
   */
  const [staleAfterCut, setStaleAfterCut] = useState(false);
  const readAfterCut = useCallback(async (): Promise<boolean> => {
    try {
      await workspace?.runtime.syncNow();
    } catch {
      return false;
    }
    return await latestRefreshList.current();
  }, [workspace]);
  const latestReadAfterCut = useRef(readAfterCut);
  latestReadAfterCut.current = readAfterCut;
  const rereadAfterCut = useCallback(async (caughtError: unknown) => {
    if (!isDirectWriteInDoubt(caughtError)) {
      return;
    }
    const read =
      (await workerAnswers()) && (await latestReadAfterCut.current());
    setStaleAfterCut(!read);
  }, []);
  /** A refused version is stale: the list is read again at once, without asking whether the Worker answers (it just did). */
  const rereadAfterConflict = useCallback(
    async (caughtError: unknown): Promise<boolean> => {
      if (rpcErrorCode(caughtError) !== "CONFLICT") {
        return false;
      }
      const read = await latestReadAfterCut.current().catch(() => false);
      setStaleAfterCut(!read);
      return read;
    },
    []
  );
  /**
   * Taken once, from the reread of the conflict: a later read of the list (another action, a sync of this device) may
   * hold a change the person was never told about, and saving over it would erase it. The fields nobody touched take
   * the values read with the version, so the next save does not send an old one with it. False when the reread has
   * nothing newer than what was refused (the customer left the list, or this device's copy did not catch up).
   */
  const takeReread = useCallback(
    async (editing: CustomerReadModel): Promise<boolean> => {
      // the device's rows are read here: the screen only shows them after a later render
      const rows = workspace
        ? listLocalCustomers(
            await workspace.stores.writer.rows("customers").catch(() => []),
            organizationId,
            status
          )
        : serverRowsRef.current;
      const row = rows.find((candidate) => candidate.id === editing.id);
      const refused = versionToSend(rereadVersionOfRef.current, editing);
      if (!row || row.version <= refused) {
        return false;
      }
      rereadVersionOfRef.current = { id: row.id, version: row.version };
      const opened = draftOfCustomer(editing);
      const reread = draftOfCustomer(row);
      setDraft((typed) =>
        joinReread(SAME_CUSTOMER_FIELDS, { opened, reread, typed })
      );
      // the row is the new starting point; its version stays the opened one, which a change of tab goes back to
      setEditingCustomer({ ...row, version: editing.version });
      return true;
    },
    [organizationId, status, workspace]
  );
  /** A creation has no version to be stale: only an edit reads again on a conflict. */
  const rereadAfterSaveFailure = useCallback(
    async (
      caughtError: unknown,
      editing: CustomerReadModel | null
    ): Promise<boolean> => {
      let read = false;
      if (editing && (await rereadAfterConflict(caughtError))) {
        read = await takeReread(editing);
      }
      rereadAfterCut(caughtError).catch(() => undefined);
      return read;
    },
    [rereadAfterConflict, rereadAfterCut, takeReread]
  );
  useConnectionReturn(() => {
    if (staleAfterCut) {
      setStaleAfterCut(false);
      latestReadAfterCut.current().then(
        (read) => setStaleAfterCut(!read),
        () => undefined
      );
    }
  });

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
  } = useCustomerImportDialog(handleImportLoadFailed);
  /** The person went to do something else: an import still downloading would arrive over it; one on screen stays. */
  const giveUpImportDownload = useCallback(() => {
    if (importLoading) {
      closeImport();
    }
  }, [closeImport, importLoading]);

  const handleDraftChange = useCallback(
    (field: keyof CustomerDraft, value: string) => {
      setDraft((current) => ({ ...current, [field]: value }));
      setDuplicateMatches([]);
      setError(null);
      showNotice(null);
    },
    [showNotice]
  );

  const handleStatus = useCallback(
    (nextStatus: CustomerListStatus) => {
      if (nextStatus === status) {
        return;
      }
      if (nextStatus === "archived") {
        giveUpImportDownload();
      }
      customerLoadSequence.current += 1;
      setCustomers([]);
      setIsLoading(true);
      setError(null);
      setLoadError(null);
      setStatus(nextStatus);
      // leaving the list the conflict was read into drops its version: a kept edit sends the one the form opened
      // with, so a change the person may no longer remember is warned about again
      rereadVersionOfRef.current = null;
      setDuplicateMatches([]);
      showNotice(null);
    },
    [giveUpImportDownload, showNotice, status]
  );

  /** A new customer's form, started from `next` unless what the person typed in one was kept. */
  const openNewForm = useCallback(
    (pressed: HTMLElement | undefined, next: CustomerDraft) => {
      originRef.current = () =>
        pressed?.isConnected ? pressed : newButtonRef.current;
      showNewForm(keptNew ?? { draft: next, start: next });
      setKeptNew(null);
      setDuplicateMatches([]);
      setError(null);
      showNotice(null);
      setFormOpen(true);
    },
    [keptNew, showNewForm, showNotice]
  );

  // what was pressed is the header button or "Cadastrar outro" in the notice
  const handleNew = useCallback(
    (event?: MouseEvent<HTMLElement>) =>
      openNewForm(event?.currentTarget, emptyCustomerDraft),
    [openNewForm]
  );

  const handleNewFromSearch = useCallback(
    (event: MouseEvent<HTMLButtonElement>) =>
      openNewForm(event.currentTarget, customerDraftFromSearch(query)),
    [openNewForm, query]
  );

  const handleEdit = useCallback(
    (customer: CustomerReadModel) => {
      // the row that opened the edit
      originRef.current = () =>
        document.querySelector<HTMLElement>(
          `[data-customer-id="${customer.id}"] [data-row-open]`
        );
      const kept = keptEdit?.customer.id === customer.id ? keptEdit : null;
      if (!kept) {
        rereadVersionOfRef.current = null;
      }
      // one slot for edits: opening another customer's drops what the previous one held
      setKeptEdit(null);
      setEditingCustomer(kept?.customer ?? customer);
      setDraft(kept?.draft ?? draftOfCustomer(customer));
      setDuplicateMatches([]);
      setError(null);
      showNotice(null);
      setFormOpen(true);
    },
    [keptEdit, showNotice]
  );

  const handleUseExisting = useCallback(
    (customer: CustomerReadModel) => {
      const locked = lockedReasonFor(
        syncStates.get(customer.id),
        updateStates.get(customer.id)
      );
      if (locked) {
        // the same lock as the card: nothing is edited on top of an unconfirmed change
        setError(locked);
        showNotice(null);
        setDuplicateMatches([]);
        focusFeedback();
        return;
      }
      setStatus(customer.status);
      // the form now shows the match's data, so its version is the one to send
      rereadVersionOfRef.current = null;
      // what was typed in this customer's edit comes back only over the data it was typed on
      const sameEdit =
        keptEdit?.customer.id === customer.id &&
        keptEdit.customer.version === customer.version;
      setKeptEdit(null);
      setEditingCustomer(customer);
      setDraft(sameEdit ? keptEdit.draft : draftOfCustomer(customer));
      setDuplicateMatches([]);
      setError(null);
      showNotice(
        customer.status === "archived"
          ? "Cadastro existente selecionado. Ele continua arquivado até você restaurá-lo."
          : "Cadastro existente selecionado para revisão. Nenhum dado foi mesclado."
      );
      // the button that was pressed is gone with the panel: the notice, in the form, is where the focus goes
      focusFeedback();
    },
    [focusFeedback, keptEdit, showNotice, syncStates, updateStates]
  );

  /** "Cancelar": the form closes and what was typed is thrown away. */
  const handleCancelEdit = useCallback(() => {
    // a new customer's "Cancelar" leaves the version read for the kept edit
    if (editingCustomer) {
      rereadVersionOfRef.current = null;
    }
    setFormOpen(false);
    setDuplicateMatches([]);
    setError(null);
    showNotice(null);
  }, [editingCustomer, showNotice]);

  /** Esc and "Fechar": the form closes and the draft stays, in memory, for the next opening of the same form. */
  const handleDismiss = useCallback(() => {
    // a form left as it opened is not kept: what the search wrote is not what the person typed
    if (hasTypedWork) {
      if (editingCustomer) {
        setKeptEdit({ customer: editingCustomer, draft });
      } else {
        setKeptNew({ draft, start });
      }
    }
    setFormOpen(false);
    setDuplicateMatches([]);
    setError(null);
    showNotice(null);
  }, [draft, editingCustomer, hasTypedWork, showNotice, start]);

  /** The form is empty again only once it has finished closing: what was kept is in its slot. */
  const handleFormClosed = useCallback(() => {
    setContactError(null);
    showNewForm(BLANK_NEW_FORM);
    // what the save said takes the focus, on the notice itself (not on the button inside it)
    if (noticeRef.current) {
      focusLater(() => feedbackRef.current?.focus());
    }
  }, [showNewForm]);

  /** With a message to read the focus goes to it once the form is gone; without one, back to what opened the form. */
  const finalFocus = useCallback(
    () => (noticeRef.current ? false : (originRef.current() ?? true)),
    []
  );

  const persistCustomer = useCallback(async () => {
    const madeName = draft.name.trim();
    const profile = {
      email: draft.email,
      name: draft.name,
      notes: draft.notes,
      organizationId,
      phone: draft.phone,
    };
    if (editingCustomer && workspace && !workspace.online) {
      // Queued on this device (from the version the person edited) and shown at once.
      const stores = workspace.runtime.context();
      if (!stores || stores.organizationId !== organizationId) {
        throw new Error("offline_runtime_unavailable");
      }
      await updateOfflineCustomer({
        current: {
          id: editingCustomer.id,
          version: versionToSend(rereadVersionOfRef.current, editingCustomer),
        },
        deviceId: stores.deviceId,
        input: profile,
        lease: stores.lease,
        organizationId,
        outbox: stores.outbox,
      });
      return SAVED_ON_DEVICE;
    }
    if (editingCustomer) {
      const updated = await orpcClient.customer.update({
        ...profile,
        expectedVersion: versionToSend(
          rereadVersionOfRef.current,
          editingCustomer
        ),
        id: editingCustomer.id,
      });
      await keepLocalRow(workspace, updated.customer);
      return editedCustomerNotice(updated.changed, updated.customer.name);
    }
    if (workspace) {
      // Queued on this device and shown at once; sent now when there is a connection.
      const stores = workspace.runtime.context();
      if (!stores || stores.organizationId !== organizationId) {
        // not ready, or the organization changed under the screen: nothing is queued
        throw new Error("offline_runtime_unavailable");
      }
      await createOfflineCustomer({
        deviceId: stores.deviceId,
        input: profile,
        lease: stores.lease,
        organizationId,
        outbox: stores.outbox,
        writer: stores.writer,
      });
      if (workspace.online) {
        workspace.runtime.syncNow().catch(() => undefined);
        return `${newCustomerSubject(madeName)} cadastrado.`;
      }
      return SAVED_ON_DEVICE;
    }
    await orpcClient.customer.create(profile);
    return `${newCustomerSubject(madeName)} cadastrado.`;
  }, [draft, editingCustomer, organizationId, workspace]);

  const saveCustomer = useCallback(
    (allowPossibleDuplicates = false) =>
      checkAndSave({
        allowPossibleDuplicates,
        editingId: editingCustomer?.id ?? null,
        findDuplicates: () =>
          findDuplicateCustomers(draft, organizationId, workspace),
        focusFailure: focusFeedback,
        onFailure: async (caughtError, failureAction) => {
          let read = false;
          if (failureAction === "save") {
            read = await rereadAfterSaveFailure(caughtError, editingCustomer);
          }
          setError(
            saveFailureText(caughtError, failureAction, !!editingCustomer, read)
          );
        },
        onStart: () => {
          setError(null);
          showNotice(null);
        },
        persist: async () => {
          showNotice(
            await persistCustomer(),
            editingCustomer ? null : { kind: "another" }
          );
          if (editingCustomer) {
            rereadVersionOfRef.current = null;
          } else {
            // judged on what was sent, not on the list, which may not have been read again yet
            setQuery((current) =>
              filterCustomers([draft], current).length > 0 ? current : ""
            );
          }
          setFormOpen(false);
          await refreshList();
        },
        setPendingAction,
      }),
    [
      checkAndSave,
      draft,
      editingCustomer,
      focusFeedback,
      organizationId,
      persistCustomer,
      refreshList,
      rereadAfterSaveFailure,
      showNotice,
      workspace,
    ]
  );

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      await saveCustomer();
    },
    [saveCustomer]
  );

  const handleCreateAnyway = useCallback(
    () => saveCustomer(true),
    [saveCustomer]
  );

  const handleLifecycle = useCallback(
    async (
      customer: CustomerReadModel,
      action: CustomerAction,
      isUndo = false
    ) => {
      if (action !== "anonymize") {
        giveUpImportDownload();
      }
      setPendingAction(`${action}:${customer.id}`);
      setError(null);
      // the undo keeps the archived notice (and its button) until the restore works: a failure can be tried again
      if (!isUndo) {
        showNotice(null);
      }
      try {
        const input = {
          expectedVersion: customer.version,
          id: customer.id,
          organizationId,
        };
        if (action === "anonymize") {
          const anonymized =
            await orpcClient.customer.anonymizeForPrivacy(input);
          await keepLocalRow(workspace, anonymized.customer);
          showNotice("Cliente anonimizado. As vendas dele continuam.");
        } else if (action === "archive") {
          const archived = await orpcClient.customer.archive(input);
          await keepLocalRow(workspace, archived.customer);
          showNotice(
            `Cliente “${archived.customer.name}” arquivado.`,
            archived.changed
              ? { kind: "undo", customer: archived.customer }
              : null
          );
        } else {
          const restored = await orpcClient.customer.restore(input);
          await keepLocalRow(workspace, restored.customer);
          showNotice(`Cliente “${restored.customer.name}” restaurado.`);
        }
        setKeptEdit((kept) =>
          kept?.customer.id === customer.id ? null : kept
        );
        await refreshList();
      } catch (caughtError) {
        const read = await rereadAfterConflict(caughtError);
        setError(conflictMessage(caughtError, action, read));
        if (undoIsStale(caughtError)) {
          showNotice(null);
        }
        rereadAfterCut(caughtError).catch(() => undefined);
      } finally {
        setPendingAction(null);
        listFocus.release();
        focusFeedback();
      }
    },
    [
      focusFeedback,
      giveUpImportDownload,
      listFocus.release,
      organizationId,
      refreshList,
      rereadAfterConflict,
      rereadAfterCut,
      showNotice,
      workspace,
    ]
  );

  const handleRetry = useCallback(() => {
    refreshList().catch(() => undefined);
  }, [refreshList]);

  const handleAnonymize = useCallback(
    (customer: CustomerReadModel) => handleLifecycle(customer, "anonymize"),
    [handleLifecycle]
  );
  const handleArchive = useCallback(
    (customer: CustomerReadModel) => handleLifecycle(customer, "archive"),
    [handleLifecycle]
  );
  const handleRestore = useCallback(
    (customer: CustomerReadModel) => handleLifecycle(customer, "restore"),
    [handleLifecycle]
  );

  const handleViewPurchases = useCallback(
    (customer: CustomerReadModel) => {
      remember({ filter: status, query });
      rememberCustomerPurchases(
        sessionStorageOrNull(),
        organizationId,
        customer
      );
      navigateInApp("/sales/history");
    },
    [organizationId, query, remember, status]
  );

  // "Resolver em Pendências" of a row is a link: the choice is kept as it is clicked
  const handleLeaveByLink = useCallback(
    (event: MouseEvent<HTMLDivElement>) =>
      rememberOnLink(event, { filter: status, query }),
    [query, rememberOnLink, status]
  );

  // the form opened over a download gives the import up: it would arrive over what is being typed
  useLayoutEffect(() => {
    if (formOpen) {
      closeImport();
    }
  }, [closeImport, formOpen]);
  const handleImport = useCallback(() => {
    setError(null);
    showNotice(null);
    if (!browserConnection.isOnline()) {
      setError(IMPORT_NEEDS_CONNECTION);
      focusFeedback();
      return;
    }
    openImport();
  }, [focusFeedback, openImport, showNotice]);
  // after "Ver os clientes" the focus goes to the notice of what entered, not back to the button
  const importFinalFocus = useCallback(
    () => (noticeRef.current ? false : (importButtonRef.current ?? true)),
    []
  );
  const handleShowImported = useCallback(
    (entered: number) => {
      setError(null);
      showNotice(importedNotice(entered));
      // the search typed before the import would hide what entered
      setQuery("");
      closeImport();
    },
    [closeImport, showNotice]
  );
  const handleImportClosed = useCallback(() => {
    if (noticeRef.current) {
      focusLater(() => feedbackRef.current?.focus());
    }
  }, []);
  const handleImported = useCallback(() => {
    refreshList().catch(() => undefined);
  }, [refreshList]);

  noticeRef.current = notice;
  const dropNotice = useCallback(() => showNotice(null), [showNotice]);
  useDropRestoredUndo({
    archived: offeredUndo(noticeOffer),
    drop: dropNotice,
    error,
    feedbackRef,
    focusFeedback,
    notice,
    rows: customers,
  });
  const isOffline = workspace !== null && !workspace.online;
  const isPending = pendingAction !== null;
  const foundCustomers = filterCustomers(customers, query);
  useScrollBackOnce(listIsShown, opening?.scrollY ?? 0);
  const newButton = useMemo(
    () =>
      status === "active"
        ? { disabled: isPending, onClick: handleNew, ref: newButtonRef }
        : null,
    [handleNew, isPending, status]
  );
  const importButton = useMemo(
    () =>
      status === "active"
        ? {
            importButtonRef,
            isOffline,
            loading: importLoading,
            onImport: handleImport,
          }
        : null,
    [handleImport, importLoading, isOffline, status]
  );
  const handleUndoArchive = useCallback(
    (customer: CustomerReadModel) => handleLifecycle(customer, "restore", true),
    [handleLifecycle]
  );

  return (
    <div className="grid gap-4" onClickCapture={handleLeaveByLink}>
      <CustomersHeader
        importButton={importButton}
        newButton={newButton}
        titleRef={retryFocus.title}
      />
      {isOffline ? (
        <div className={REGISTRY_LIST_WIDTH}>
          <OfflineNotice id={OFFLINE_NOTICE_ID}>
            Cadastrar e editar funciona e é enviado quando a conexão voltar;
            arquivar, restaurar e anonimizar precisam de conexão.
          </OfflineNotice>
        </div>
      ) : null}
      {/* while the form is open it covers this part of the screen: what the actions say is said inside it */}
      <ResultNotice
        className={REGISTRY_LIST_WIDTH}
        error={formOpen ? null : error}
        notice={formOpen ? null : notice}
        {...offerProps(
          formOpen ? null : noticeOffer,
          handleNew,
          handleUndoArchive
        )}
        regionRef={feedbackRef}
        undoDisabled={isOffline || isPending}
        undoReasonId={isOffline ? OFFLINE_NOTICE_ID : undefined}
      />
      <CustomerForm
        contactError={contactError}
        draft={draft}
        duplicateMatches={duplicateMatches}
        editingCustomer={editingCustomer}
        error={formOpen ? error : null}
        feedbackRef={feedbackRef}
        finalFocus={finalFocus}
        isPending={isPending}
        notice={formOpen ? notice : null}
        onCancel={handleCancelEdit}
        onChange={handleDraftChange}
        onClosed={handleFormClosed}
        onCreateAnyway={handleCreateAnyway}
        onDismiss={handleDismiss}
        onSubmit={handleSubmit}
        onUseExisting={handleUseExisting}
        open={formOpen}
      />
      <CustomerImportSlot
        Dialog={ImportDialog}
        finalFocus={importFinalFocus}
        onClose={closeImport}
        onClosed={handleImportClosed}
        onEntered={handleImported}
        onShowCustomers={handleShowImported}
        open={importOpen}
      />
      <div
        className={`grid gap-4 md:flex md:items-center md:justify-between ${REGISTRY_LIST_WIDTH}`}
      >
        <div className="min-w-0 md:flex-1">
          <CustomerSearch onChange={setQuery} value={query} />
        </div>
        <SegmentedFilter
          disabled={pendingAction !== null}
          label="Estado dos clientes"
          onSelect={handleStatus}
          options={STATUS_OPTIONS}
          value={status}
        />
      </div>
      {loadError ? (
        <LoadErrorNotice
          message={loadError}
          onBlur={retryFocus.onBlur}
          onFocus={retryFocus.onFocus}
          onRetry={handleRetry}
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
          <CustomerList
            count={
              shownListCount(
                listIsShown,
                foundCustomers.length,
                customers.length,
                query,
                CUSTOMER_NOUN
              ) ?? ""
            }
            customers={foundCustomers}
            isLoading={isLoading}
            isOffline={isOffline}
            onAnonymize={handleAnonymize}
            onArchive={handleArchive}
            onAskAnonymize={giveUpImportDownload}
            onCreateFromSearch={handleNewFromSearch}
            onEdit={handleEdit}
            onRestore={handleRestore}
            onViewPurchases={
              hasCapabilityForRole(organization.role, "sale:read")
                ? handleViewPurchases
                : undefined
            }
            pendingAction={pendingAction}
            query={query}
            status={status}
            syncStates={syncStates}
            today={today}
            total={customers.length}
            updateStates={updateStates}
          />
        </div>
      )}
    </div>
  );
}
