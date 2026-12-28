import type { CustomerReadModel } from "@polaris/contracts";
import { hasCapabilityForRole } from "@polaris/domain/authorization/capabilities";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useFeedbackFocus } from "@/ui/use-feedback-focus";
import {
  type CustomerDraft,
  emptyCustomerDraft,
} from "../customers/customer-draft";
import {
  customerDraftFromSearch,
  customerErrorMessage,
  newCustomerSubject,
} from "../customers/customers-model";
import {
  findDuplicateCustomers,
  keepLocalRow,
  useCustomerSave,
} from "../customers/use-customer-save";
import { useCurrentOrganization } from "../lib/current-organization";
import { focusLater } from "../lib/focus";
import { orpcClient } from "../lib/orpc";
import { isDraftChanged, useHoldSwap } from "../lib/unsent-work";
import { useLocalWorkspace } from "../offline/runtime/use-local-workspace";

interface SaleNewCustomerInput {
  /** The dialog that picks the customer is open: the form lives over it, and never without it. */
  choosing: boolean;
  /** The sale's current customer, which "Trocar" does not offer. */
  currentCustomerId: string | null;
  /** The customer just registered, or the existing one taken, to be chosen. Nothing is associated here. */
  onChosen: (customer: CustomerReadModel) => void;
  organizationId: string;
}

/**
 * "Novo cliente" inside the choice of the sale's customer: the form of the Clientes screen over it. It writes to the
 * server only (associating needs the connection, so nothing is queued on this device), and the check for duplicates asks
 * the server too: this device's copy does not have a customer whose answer the connection cut.
 */
export function useSaleNewCustomer({
  choosing,
  currentCustomerId,
  onChosen,
  organizationId,
}: SaleNewCustomerInput) {
  const { organization } = useCurrentOrganization();
  const workspace = useLocalWorkspace(organizationId);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<CustomerDraft>(emptyCustomerDraft);
  // only what differs from this was typed by the person
  const [start, setStart] = useState<CustomerDraft>(emptyCustomerDraft);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** What the dialog under the form says once a customer was registered. */
  const [notice, setNotice] = useState<string | null>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const focusFeedback = useFeedbackFocus(feedbackRef);
  const discard = useRef<boolean>(false);
  const registered = useRef<boolean>(false);
  const {
    contactError,
    duplicateMatches,
    saveCustomer,
    setContactError,
    setDuplicateMatches,
  } = useCustomerSave(draft);
  useHoldSwap(isDraftChanged(draft, start));

  const close = useCallback(() => {
    setOpen(false);
    setDuplicateMatches([]);
    setError(null);
  }, [setDuplicateMatches]);

  useEffect(() => {
    if (!choosing) {
      close();
      setNotice(null);
    }
  }, [choosing, close]);

  const openForm = useCallback(
    (searched: string) => {
      // what Esc, "Fechar" or "voltar" kept comes back; a form left as it opened takes the new search
      if (!isDraftChanged(draft, start)) {
        const next = customerDraftFromSearch(searched);
        setStart(next);
        setDraft(next);
      }
      discard.current = false;
      registered.current = false;
      setDuplicateMatches([]);
      setError(null);
      setNotice(null);
      setOpen(true);
    },
    [draft, setDuplicateMatches, start]
  );

  const clearNotice = useCallback(() => setNotice(null), []);

  const handleChange = useCallback(
    (field: keyof CustomerDraft, value: string) => {
      setDraft((current) => ({ ...current, [field]: value }));
      setDuplicateMatches([]);
      setError(null);
    },
    [setDuplicateMatches]
  );

  const choose = useCallback(
    (customer: CustomerReadModel) => {
      onChosen(customer);
      discard.current = true;
      close();
    },
    [close, onChosen]
  );

  const save = useCallback(
    (allowPossibleDuplicates: boolean) =>
      saveCustomer({
        allowPossibleDuplicates,
        editingId: null,
        findDuplicates: () =>
          findDuplicateCustomers(draft, organizationId, null),
        focusFailure: focusFeedback,
        onFailure: (caughtError, action) =>
          setError(customerErrorMessage(caughtError, action)),
        onStart: () => setError(null),
        persist: async () => {
          const created = await orpcClient.customer.create({
            email: draft.email,
            name: draft.name,
            notes: draft.notes,
            organizationId,
            phone: draft.phone,
          });
          // the server has it: a copy that cannot be written is brought by the next pull
          await keepLocalRow(workspace, created).catch(() => undefined);
          registered.current = true;
          setNotice(`${newCustomerSubject(created.name)} cadastrado.`);
          choose(created);
        },
        setPendingAction,
      }),
    [choose, draft, focusFeedback, organizationId, saveCustomer, workspace]
  );

  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      save(false).catch(() => undefined);
    },
    [save]
  );
  const handleCreateAnyway = useCallback(() => {
    save(true).catch(() => undefined);
  }, [save]);

  const discardDraft = useCallback(() => {
    setStart(emptyCustomerDraft);
    setDraft(emptyCustomerDraft);
  }, []);

  const handleCancel = useCallback(() => {
    discard.current = true;
    close();
  }, [close]);

  const handleClosed = useCallback(() => {
    setContactError(null);
    if (discard.current) {
      discard.current = false;
      discardDraft();
    }
    if (registered.current) {
      registered.current = false;
      focusLater(() => noticeRef.current?.focus());
    }
  }, [discardDraft, setContactError]);

  // With a message to read the focus goes to it once the form is gone. Without one, to the "Novo cliente" under the
  // field: the one inside the suggestions is gone with the list
  const finalFocus = useCallback(
    () => (registered.current ? false : (buttonRef.current ?? true)),
    []
  );

  const canUseExisting = useCallback(
    (customer: CustomerReadModel) =>
      customer.status === "active" && customer.id !== currentCustomerId,
    [currentCustomerId]
  );

  return {
    allowed: hasCapabilityForRole(organization.role, "customer:update"),
    buttonRef,
    clearNotice,
    discardDraft,
    form: {
      canUseExisting,
      contactError,
      currentCustomerId,
      draft,
      duplicateMatches,
      editingCustomer: null,
      error,
      feedbackRef,
      finalFocus,
      isPending: pendingAction !== null,
      notice: null,
      onCancel: handleCancel,
      onChange: handleChange,
      onClosed: handleClosed,
      onCreateAnyway: handleCreateAnyway,
      onDismiss: close,
      onSubmit: handleSubmit,
      onUseExisting: choose,
      open: open && choosing,
    },
    notice,
    noticeRef,
    openForm,
  };
}
