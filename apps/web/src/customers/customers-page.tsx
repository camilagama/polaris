import type {
  CustomerDuplicateMatchReadModel,
  CustomerReadModel,
} from "@polaris/contracts";
import { hasCapabilityForRole } from "@polaris/domain/authorization/capabilities";
import {
  type FormEvent,
  type MouseEvent,
  useCallback,
  useEffect,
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
import { focusIsLost, focusLater } from "../lib/focus";
import { formatQuantity } from "../lib/format";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { useCurrentOrganization } from "../lib/current-organization";
import { useStoreToday } from "../lib/use-store-today";
import { orpcClient } from "../lib/orpc";
import { isConnectionFailure, rpcErrorCode } from "../lib/rpc-error";
import { readWithRetry } from "../lib/read-with-retry";
import { useHoldSwap } from "../lib/unsent-work";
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
} from "./customer-draft";
import { CustomerForm } from "./customer-form";
import { CustomerList } from "./customer-list";
import {
  CONTACT_REQUIRED_TEXT,
  type ContactError,
  CUSTOMER_EMAIL_INVALID_TEXT,
  type CustomerAction,
  type CustomerFailure,
  type CustomerListStatus,
  conflictMessage,
  customerErrorMessage,
  editedCustomerNotice,
  filterCustomers,
  hasCustomerContact,
  hasMalformedCustomerEmail,
  lockedReasonFor,
  newCustomerSubject,
  STATUS_OPTIONS,
} from "./customers-model";
import {
  findLocalDuplicates,
  listLocalCustomers,
  toLocalCustomerRow,
} from "./local-customers";
import { navigateInApp } from "../app-shell/address";
import { OfflineNotice } from "../app-shell/offline-notice";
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

const CUSTOMER_NOUN = ["cliente", "clientes"] as const;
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

/**
 * After the server changed a customer, the same row goes into the local
 * collection (when the runtime is on), so the list read from the device shows
 * it at once instead of waiting for the next pull; the pull later writes the
 * same version again.
 */
async function keepLocalRow(
  workspace: ReturnType<typeof useLocalWorkspace>,
  customer: CustomerReadModel
): Promise<void> {
  if (workspace) {
    await workspace.stores.writer.upsert("customers", [
      toLocalCustomerRow(customer),
    ]);
  }
}

/**
 * The submit button is disabled while the check runs, and the browser lets the focus go (to the body or to the dialog
 * itself). Someone who has already moved to another field keeps it there.
 */
function focusDuplicatesHeadingIfLost(): void {
  const active = document.activeElement;
  const lost =
    focusIsLost() ||
    active?.getAttribute("role") === "dialog" ||
    (active instanceof HTMLButtonElement && active.type === "submit");
  if (lost) {
    document.getElementById("customer-duplicate-heading")?.focus();
  }
}

interface RereadVersion {
  id: string;
  version: number;
}

/** The version a save sends: the one the conflict's reread brought, else the one the form opened with. */
function versionToSend(
  reread: RereadVersion | null,
  customer: CustomerReadModel
): number {
  return reread?.id === customer.id ? reread.version : customer.version;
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

export function CustomersPage() {
  const { organization, organizationId } = useCurrentOrganization();
  const today = useStoreToday(organization.timezone);
  const workspace = useLocalWorkspace(organizationId);
  const [syncStates, setSyncStates] = useState<
    ReadonlyMap<string, PendingCustomer>
  >(new Map());
  const [updateStates, setUpdateStates] = useState<
    ReadonlyMap<string, PendingCustomerUpdate>
  >(new Map());
  const [status, setStatus] = useState<CustomerListStatus>("active");
  const [customers, setCustomers] = useState<CustomerReadModel[]>([]);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<CustomerDraft>(emptyCustomerDraft);
  const [editingCustomer, setEditingCustomer] =
    useState<CustomerReadModel | null>(null);
  const [duplicateMatches, setDuplicateMatches] = useState<
    CustomerDuplicateMatchReadModel[]
  >([]);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [contactError, setContactError] = useState<ContactError | null>(null);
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
  // the draft kept when the form was closed by Esc or "Fechar": "new", or the id of the customer being edited
  const keptRef = useRef<string | null>(null);
  // the customer's version as the reread of its own conflict brought it: the next save of it sends this one
  const rereadVersionOfRef = useRef<RereadVersion | null>(null);
  // the last list of the server that reached the screen
  const serverRowsRef = useRef<CustomerReadModel[]>([]);
  const noticeRef = useRef<string | null>(null);
  // a customer was just made: the notice offers "Cadastrar outro"
  const [justCreated, setJustCreated] = useState(false);
  useHoldSwap(isCustomerDraftChanged(draft, editingCustomer));
  // any change of the form (typing, picking another customer, clearing) takes the contact error away
  useEffect(() => setContactError(null), [draft]);

  /**
   * What an action ended with is said at the top of the screen, and the focus goes there: the form, the menu or the
   * confirmation the person was in is gone or far away. The effect runs after the render that draws the message.
   */
  const focusFeedback = useFeedbackFocus(feedbackRef);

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
      .catch((caughtError) => {
        if (!cancelled) {
          setLoadError(customerErrorMessage(caughtError, "load"));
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
   * A write whose answer the connection cut may be saved while the list does not show it: the list is read again
   * at once when the Worker still answers (an isolated cut), or when the connection returns. Never the write itself.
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
    if (!isConnectionFailure(caughtError)) {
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
   * hold a change the person was never told about, and saving over it would erase it.
   */
  const keepRereadVersion = useCallback(
    async (id: string): Promise<void> => {
      // the device's rows are read here: the screen only shows them after a later render
      const rows = workspace
        ? listLocalCustomers(
            await workspace.stores.writer.rows("customers").catch(() => []),
            organizationId,
            status
          )
        : serverRowsRef.current;
      const row = rows.find((candidate) => candidate.id === id);
      rereadVersionOfRef.current = row ? { id, version: row.version } : null;
    },
    [organizationId, status, workspace]
  );
  /** A creation has no version to be stale: only an edit reads again on a conflict. */
  const rereadAfterSaveFailure = useCallback(
    async (
      caughtError: unknown,
      editingId: string | null
    ): Promise<boolean> => {
      let read = false;
      if (editingId && (await rereadAfterConflict(caughtError))) {
        await keepRereadVersion(editingId);
        read = true;
      }
      rereadAfterCut(caughtError).catch(() => undefined);
      return read;
    },
    [keepRereadVersion, rereadAfterConflict, rereadAfterCut]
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

  const handleDraftChange = useCallback(
    (field: keyof CustomerDraft, value: string) => {
      setDraft((current) => ({ ...current, [field]: value }));
      setDuplicateMatches([]);
      setError(null);
      setNotice(null);
    },
    []
  );

  const handleStatus = useCallback(
    (nextStatus: CustomerListStatus) => {
      if (nextStatus === status) {
        return;
      }
      customerLoadSequence.current += 1;
      setCustomers([]);
      setIsLoading(true);
      setError(null);
      setLoadError(null);
      setStatus(nextStatus);
      // the person left the list the conflict was read into: a kept edit goes back to sending the version the form
      // opened with, and a stale one is refused again
      rereadVersionOfRef.current = null;
      // what Esc or "Fechar" kept stays; a form closed untouched does not, or it would reopen an old record
      if (
        keptRef.current === null ||
        !isCustomerDraftChanged(draft, editingCustomer)
      ) {
        keptRef.current = null;
        setEditingCustomer(null);
        setDraft(emptyCustomerDraft);
      }
      setDuplicateMatches([]);
      setNotice(null);
    },
    [draft, editingCustomer, status]
  );

  const handleNew = useCallback((event?: MouseEvent<HTMLElement>) => {
    // what was pressed (the header button or "Cadastrar outro" in the notice)
    const pressed = event?.currentTarget;
    originRef.current = () =>
      pressed?.isConnected ? pressed : newButtonRef.current;
    if (keptRef.current !== "new") {
      setEditingCustomer(null);
      setDraft(emptyCustomerDraft);
    }
    keptRef.current = null;
    setDuplicateMatches([]);
    setError(null);
    setNotice(null);
    setJustCreated(false);
    setFormOpen(true);
  }, []);

  const handleEdit = useCallback((customer: CustomerReadModel) => {
    // the row that opened the edit
    originRef.current = () =>
      document.querySelector<HTMLElement>(
        `[data-customer-id="${customer.id}"] [data-row-open]`
      );
    if (keptRef.current !== customer.id) {
      rereadVersionOfRef.current = null;
      setEditingCustomer(customer);
      setDraft(draftOfCustomer(customer));
    }
    keptRef.current = null;
    setDuplicateMatches([]);
    setError(null);
    setNotice(null);
    setJustCreated(false);
    setFormOpen(true);
  }, []);

  const handleUseExisting = useCallback(
    (customer: CustomerReadModel) => {
      const locked = lockedReasonFor(
        syncStates.get(customer.id),
        updateStates.get(customer.id)
      );
      if (locked) {
        // the same lock as the card: nothing is edited on top of an unconfirmed change
        setError(locked);
        setNotice(null);
        setDuplicateMatches([]);
        focusFeedback();
        return;
      }
      setStatus(customer.status);
      // the form now shows the match's data, so its version is the one to send
      rereadVersionOfRef.current = null;
      setEditingCustomer(customer);
      setDraft(draftOfCustomer(customer));
      setDuplicateMatches([]);
      setError(null);
      setNotice(
        customer.status === "archived"
          ? "Cadastro existente selecionado. Ele continua arquivado até você restaurá-lo."
          : "Cadastro existente selecionado para revisão. Nenhum dado foi mesclado."
      );
      // the button that was pressed is gone with the panel: the notice, in the form, is where the focus goes
      focusFeedback();
    },
    [focusFeedback, syncStates, updateStates]
  );

  /** "Cancelar": the form closes and what was typed is thrown away. */
  const handleCancelEdit = useCallback(() => {
    keptRef.current = null;
    rereadVersionOfRef.current = null;
    setFormOpen(false);
    setDuplicateMatches([]);
    setError(null);
    setNotice(null);
  }, []);

  /** Esc and "Fechar": the form closes and the draft stays, in memory, for the next opening of the same form. */
  const handleDismiss = useCallback(() => {
    keptRef.current = editingCustomer?.id ?? "new";
    setFormOpen(false);
    setDuplicateMatches([]);
    setError(null);
    setNotice(null);
  }, [editingCustomer]);

  /** The form is empty again only once it has finished closing (and only when nothing was kept). */
  const handleFormClosed = useCallback(() => {
    setContactError(null);
    if (keptRef.current === null) {
      setEditingCustomer(null);
      setDraft(emptyCustomerDraft);
    }
    // what the save said takes the focus, on the notice itself (not on the button inside it)
    if (noticeRef.current) {
      focusLater(() => feedbackRef.current?.focus());
    }
  }, []);

  /** With a message to read the focus goes to it once the form is gone; without one, back to what opened the form. */
  const finalFocus = useCallback(
    () => (noticeRef.current ? false : (originRef.current() ?? true)),
    []
  );

  const findDraftDuplicates = useCallback(async () => {
    if (workspace) {
      const [rows, snapshot] = await Promise.all([
        workspace.stores.writer.rows("customers"),
        workspace.stores.outbox.snapshot(),
      ]);
      return findLocalDuplicates(
        // a phone or e-mail changed by an edit that is still waiting counts
        overlayPendingCustomerEdits(rows, snapshot.commands),
        organizationId,
        { email: draft.email, phone: draft.phone }
      );
    }
    const result = await readWithRetry((signal) =>
      orpcClient.customer.findPossibleDuplicates(
        {
          email: draft.email,
          organizationId,
          phone: draft.phone,
        },
        { signal }
      )
    );
    return result.matches;
  }, [draft.email, draft.phone, organizationId, workspace]);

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
        current: editingCustomer,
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

  /**
   * Where the focus goes when a save ends. A failure is said in the form, which is still open, and takes the person to
   * the alert; a save closes the form, and the focus goes to the notice when it has closed (`finalFocus`); a panel of
   * possible duplicates takes the focus to its heading only when the check let it go (the disabled submit button
   * drops it), and never to a button that would choose for the person.
   */
  const settleFocus = useCallback(
    (outcome: "duplicates" | "failed" | "saved") => {
      if (outcome === "failed") {
        focusFeedback();
      } else if (outcome === "duplicates") {
        focusLater(focusDuplicatesHeadingIfLost);
      }
    },
    [focusFeedback]
  );

  const saveCustomer = useCallback(
    async (allowPossibleDuplicates = false) => {
      if (!hasCustomerContact(draft)) {
        // beside the button and on the fields, not at the top of the page (U-24)
        setContactError({ field: "both", text: CONTACT_REQUIRED_TEXT });
        setError(null);
        setNotice(null);
        focusLater(() => document.getElementById("customer-phone")?.focus());
        return;
      }
      if (hasMalformedCustomerEmail(draft)) {
        setContactError({ field: "email", text: CUSTOMER_EMAIL_INVALID_TEXT });
        setError(null);
        setNotice(null);
        focusLater(() => document.getElementById("customer-email")?.focus());
        return;
      }
      setContactError(null);

      const needsDuplicateCheck = !(editingCustomer || allowPossibleDuplicates);
      if (editingCustomer) {
        setPendingAction(`update:${editingCustomer.id}`);
      } else if (allowPossibleDuplicates) {
        setPendingAction("create");
      } else {
        setPendingAction("duplicate-check");
      }
      setError(null);
      setNotice(null);
      setDuplicateMatches([]);
      let failureAction: "duplicate-check" | "save" = "save";
      if (needsDuplicateCheck) {
        failureAction = "duplicate-check";
      }
      // the panel of the possible duplicates is read by its own live region (U-25); the focus goes to its heading only if lost
      let outcome: "duplicates" | "failed" | "saved" = "failed";
      try {
        if (needsDuplicateCheck) {
          const matches = await findDraftDuplicates();
          if (matches.length > 0) {
            outcome = "duplicates";
            setDuplicateMatches(matches);
            return;
          }
          failureAction = "save";
        }
        setNotice(await persistCustomer());
        setJustCreated(!editingCustomer);
        keptRef.current = null;
        rereadVersionOfRef.current = null;
        setFormOpen(false);
        await refreshList();
        outcome = "saved";
      } catch (caughtError) {
        let read = false;
        if (failureAction === "save") {
          read = await rereadAfterSaveFailure(
            caughtError,
            editingCustomer?.id ?? null
          );
        }
        setError(
          saveFailureText(caughtError, failureAction, !!editingCustomer, read)
        );
      } finally {
        setPendingAction(null);
        settleFocus(outcome);
      }
    },
    [
      draft,
      editingCustomer,
      findDraftDuplicates,
      persistCustomer,
      refreshList,
      rereadAfterSaveFailure,
      settleFocus,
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
    async (customer: CustomerReadModel, action: CustomerAction) => {
      setPendingAction(`${action}:${customer.id}`);
      setError(null);
      setNotice(null);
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
          setNotice("Cliente anonimizado. As vendas dele continuam.");
        } else if (action === "archive") {
          const archived = await orpcClient.customer.archive(input);
          await keepLocalRow(workspace, archived.customer);
          setNotice(`Cliente “${archived.customer.name}” arquivado.`);
        } else {
          const restored = await orpcClient.customer.restore(input);
          await keepLocalRow(workspace, restored.customer);
          setNotice(`Cliente “${restored.customer.name}” restaurado.`);
        }
        if (editingCustomer?.id === customer.id) {
          setEditingCustomer(null);
          setDraft(emptyCustomerDraft);
        }
        await refreshList();
      } catch (caughtError) {
        const read = await rereadAfterConflict(caughtError);
        setError(conflictMessage(caughtError, action, read));
        rereadAfterCut(caughtError).catch(() => undefined);
      } finally {
        setPendingAction(null);
        focusFeedback();
      }
    },
    [
      editingCustomer,
      focusFeedback,
      organizationId,
      refreshList,
      rereadAfterConflict,
      rereadAfterCut,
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
      rememberCustomerPurchases(
        sessionStorageOrNull(),
        organizationId,
        customer
      );
      navigateInApp("/sales/history");
    },
    [organizationId]
  );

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
  const handleImport = useCallback(() => {
    setError(null);
    setNotice(null);
    setJustCreated(false);
    if (!browserConnection.isOnline()) {
      setError(IMPORT_NEEDS_CONNECTION);
      focusFeedback();
      return;
    }
    openImport();
  }, [focusFeedback, openImport]);
  // after "Ver os clientes" the focus goes to the notice of what entered, not back to the button
  const importFinalFocus = useCallback(
    () => (noticeRef.current ? false : (importButtonRef.current ?? true)),
    []
  );
  const handleShowImported = useCallback(
    (entered: number) => {
      setError(null);
      setNotice(importedNotice(entered));
      closeImport();
    },
    [closeImport]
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
  const isOffline = workspace !== null && !workspace.online;
  const isPending = pendingAction !== null;
  const foundCustomers = filterCustomers(customers, query);
  const listIsShown = !(isLoading || loadError);
  const retryFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    loadError !== null
  );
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
  const noticeAction = useMemo(
    () =>
      justCreated
        ? { label: "Cadastrar outro", onClick: handleNew }
        : undefined,
    [handleNew, justCreated]
  );

  return (
    <div className="grid gap-4">
      <CustomersHeader
        importButton={importButton}
        newButton={newButton}
        titleRef={retryFocus.title}
      />
      {isOffline ? (
        <OfflineNotice>
          Cadastrar e editar funciona e é enviado quando a conexão voltar;
          arquivar, restaurar e anonimizar precisam de conexão.
        </OfflineNotice>
      ) : null}
      {/* while the form is open it covers this part of the screen: what the actions say is said inside it */}
      <ResultNotice
        className={REGISTRY_LIST_WIDTH}
        error={formOpen ? null : error}
        notice={formOpen ? null : notice}
        noticeAction={formOpen ? undefined : noticeAction}
        regionRef={feedbackRef}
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
      )}
    </div>
  );
}
