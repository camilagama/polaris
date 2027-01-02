import type { CustomerReadModel } from "@polaris/contracts";
import SearchIcon from "lucide-react/dist/esm/icons/search";
import {
  type ComponentProps,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { describedByIds } from "@/lib/described-by";
import { withoutRetryAsk } from "@/lib/retry-notice";
import { cn } from "@/lib/utils";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { BlockHeader as Heading } from "@/ui/block-header";
import { Button } from "@/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/ui/combobox";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogForm,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { FORM_NOTICE_CLASS } from "@/ui/dialog-layout";
import { Field, FieldDescription, FieldLabel } from "@/ui/field";
import { InputGroup, InputGroupAddon } from "@/ui/input-group";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { ResultAlert, ResultNotice } from "@/ui/result-notice";
import { RetryButton } from "@/ui/retry-button";
import {
  isSearchClearPress,
  keepSearchFocus,
  SEARCH_CANCEL_HIDDEN_CLASS,
  SearchClearButton,
  SearchHint,
  useNarrowHint,
} from "@/ui/search-field";
import { StatusLine } from "@/ui/status-line";
import { TextLink } from "@/ui/text-link";
import { NAME_CLASS, SUPPORT_CLASS } from "@/ui/title-class";
import { useGuardedDialog } from "@/ui/use-guarded-dialog";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { CustomerForm } from "../customers/customer-form";
import { filterCustomers } from "../customers/customers-model";
import { useConnectionOnline } from "../lib/browser-connection";
import { type NewestRead, overtakenResult } from "../lib/newest-read";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import { SAVING_TEXT } from "../lib/save-text";
import { useHoldSwap } from "../lib/unsent-work";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { CurrentCustomerSummary } from "./customer-summary";
import {
  type ActionState,
  actionButtonLabels,
  availableActions,
  beginLinkSubmission,
  buildLinkCommand,
  CHOOSE_CUSTOMER_HINT,
  type CurrentCustomerView,
  type CustomerOption,
  currentCustomerId,
  currentCustomerLoaded,
  currentCustomerLoadFailed,
  currentCustomerLoading,
  currentCustomerView,
  customerContact,
  customerPicked,
  customersLoaded,
  customersLoadFailed,
  customersLoading,
  failureAfterReads,
  historyNeedsCustomerList,
  historyRows,
  initialLinkPanelState,
  isLatestRequest,
  type LinkAction,
  type LinkCommand,
  linkLoaded,
  linkLoadFailed,
  linkLoading,
  linkSubmitRefused,
  linkSubmitted,
  mapLinkError,
  nextRequestToken,
  OFFLINE_REASON,
  type PickerView,
  pickerView,
  type RequestSequence,
  rejectLinkCommand,
  type SaleCustomerLinkChange,
  selectCustomer,
  submissionView,
  VALUES_UNCHANGED_NOTE,
} from "./sale-customer-link-model";
import { useSaleNewCustomer } from "./use-sale-new-customer";

const CUSTOMER_PANEL_TITLE = "Cliente da venda";

function sendCommand(command: LinkCommand): Promise<SaleCustomerLinkChange> {
  switch (command.action) {
    case "assign":
      return orpcClient.sale.assignCustomer(command.input);
    case "reassign":
      return orpcClient.sale.reassignCustomer(command.input);
    default:
      return orpcClient.sale.unassignCustomer(command.input);
  }
}

/** The dialog of a sale whose link is not read yet: there is nothing to send. */
const UNREAD_ASSIGN: ActionState = {
  action: "assign",
  enabled: false,
  hint: CHOOSE_CUSTOMER_HINT,
  label: actionButtonLabels.assign,
};

/** Why the actions of the customer are off, in sight: the buttons point at it (`connectionControlProps`). */
export function OfflineReason({
  className,
  id,
}: {
  className?: string;
  id: string;
}) {
  return (
    <p className={cn(SUPPORT_CLASS, className)} id={id}>
      {OFFLINE_REASON}
    </p>
  );
}

/** Associate or change: the main action of the panel, which opens the dialog that picks the customer. */
function ChooseButton({
  action,
  busy,
  onChoose,
  online,
  reasonId,
  ref,
  variant,
}: {
  action: ActionState;
  busy: boolean;
  onChoose: () => void;
  online: boolean;
  reasonId: string;
  ref: Ref<HTMLButtonElement>;
  variant: ComponentProps<typeof Button>["variant"];
}) {
  return (
    <Button
      aria-disabled={busy || undefined}
      {...connectionControlProps(online, reasonId)}
      onClick={busy || !online ? undefined : onChoose}
      ref={ref}
      type="button"
      variant={variant}
    >
      {action.label}
    </Button>
  );
}

/**
 * Who the sale has now, said above the field when the dialog turned into a change under the person's eyes: the name
 * that is about to be taken off the sale.
 */
function CurrentCustomerLine({
  id,
  onRetry,
  view,
}: {
  id: string;
  onRetry: () => void;
  view: CurrentCustomerView;
}) {
  const failed = view.kind === "customer-error";
  const nameRef = useRef<HTMLSpanElement>(null);
  // the button leaves with the touch: the focus goes to the name, which is drawn while it reads
  const retry = useCallback(() => {
    nameRef.current?.focus();
    onRetry();
  }, [onRetry]);
  return (
    <div className="grid justify-items-start gap-2" id={id}>
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 [overflow-wrap:anywhere]">
        <span className="text-muted-foreground">Cliente atual:</span>{" "}
        <span
          className={
            failed
              ? "focus-ring rounded-sm text-destructive"
              : `focus-ring rounded-sm ${NAME_CLASS}`
          }
          ref={nameRef}
          role="status"
          tabIndex={-1}
        >
          {failed ? withoutRetryAsk(view.label) : view.label}
        </span>
      </p>
      {failed ? <RetryButton onClick={retry} /> : null}
    </div>
  );
}

interface ChooseDialogProps {
  action: ActionState;
  /** What the button says and sends: it stays while the dialog fades after the sale got a customer. */
  asking: LinkAction;
  /** Present only when the dialog turned into a change while open; nothing is sent until the name is in sight. */
  current: { onRetry: () => void; view: CurrentCustomerView } | null;
  /** What the last attempt said, when it did not go through: said here, since the dialog covers the panel. */
  error: string | null;
  finalFocus: DialogFinalFocus | undefined;
  hintId: string;
  newCustomer: SaleCustomerLink["newCustomer"];
  onCancel: () => void;
  onClosed: () => void;
  /** Esc and "Fechar": the dialog closes and the customer picked is kept for the next opening. */
  onDismiss: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  online: boolean;
  open: boolean;
  picker: ReactNode;
  submitting: boolean;
}

/**
 * The customer to associate, or to change to, in a form dialog (the whole screen on a phone): the picker and the one
 * button that sends it, off with its reason (`aria-disabled`) until a customer other than the current is chosen. Esc
 * and "Fechar" send nothing and keep the customer picked; nothing closes while it is sending.
 */
function ChooseDialog({
  action,
  asking,
  current,
  error,
  finalFocus,
  hintId,
  newCustomer,
  onCancel,
  onClosed,
  onDismiss,
  onSubmit,
  online,
  open,
  picker,
  submitting,
}: ChooseDialogProps) {
  const guarded = useGuardedDialog({
    busy: submitting,
    onClosed,
    onDismiss,
  });
  const currentId = useId();
  const offlineId = useId();
  const unnamed = current !== null && current.view.kind !== "customer";
  // the line describes the button even once named: it came in without being announced, and the name is who goes off
  const describedBy = [
    !action.enabled && action.hint ? hintId : null,
    current ? currentId : null,
    online ? null : offlineId,
  ].filter(Boolean);
  return (
    <Dialog
      disablePointerDismissal
      onOpenChange={guarded.onOpenChange}
      onOpenChangeComplete={guarded.onOpenChangeComplete}
      open={open}
    >
      <DialogContent finalFocus={finalFocus} layout="form">
        <DialogForm onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>{actionButtonLabels[asking]}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <ResultNotice
              notice={newCustomer.notice}
              regionRef={newCustomer.noticeRef}
            />
            {error ? <ResultAlert tone="error">{error}</ResultAlert> : null}
            {current ? (
              <CurrentCustomerLine
                id={currentId}
                onRetry={current.onRetry}
                view={current.view}
              />
            ) : null}
            {picker}
            {!action.enabled && action.hint ? (
              <p className={SUPPORT_CLASS} id={hintId}>
                {action.hint}
              </p>
            ) : null}
          </DialogBody>
          {online ? null : (
            <OfflineReason className={FORM_NOTICE_CLASS} id={offlineId} />
          )}
          <DialogFooter>
            <Button
              disabled={submitting}
              onClick={onCancel}
              size="xl"
              type="button"
              variant="outline"
            >
              Cancelar
            </Button>
            <Button
              aria-describedby={describedBy.join(" ") || undefined}
              aria-disabled={
                !(action.enabled && online) || unnamed || undefined
              }
              size="xl"
              type="submit"
            >
              {submitting ? SAVING_TEXT : actionButtonLabels[asking]}
            </Button>
          </DialogFooter>
        </DialogForm>
        {/* outside the form of the choice (its submit would reach it) and inside its content, so Base UI nests the two */}
        {newCustomer.allowed ? <CustomerForm {...newCustomer.form} /> : null}
      </DialogContent>
    </Dialog>
  );
}

interface RemoveButtonProps {
  action: ActionState;
  hintId: string;
  onAsk: () => void;
  online: boolean;
  reasonId: string;
}

/** Removing the customer is destructive: the button only asks; the question is `RemoveDialog`. */
function RemoveButton({
  action,
  hintId,
  onAsk,
  online,
  reasonId,
}: RemoveButtonProps) {
  return (
    <Button
      aria-describedby={!action.enabled && action.hint ? hintId : undefined}
      aria-disabled={!action.enabled || undefined}
      {...connectionControlProps(online, reasonId)}
      onClick={action.enabled && online ? onAsk : undefined}
      type="button"
      variant="outline"
    >
      {action.label}
    </Button>
  );
}

interface RemoveDialogProps {
  finalFocus: DialogFinalFocus | undefined;
  onCancel: () => void;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
  online: boolean;
  open: boolean;
}

/** The question that comes before removing: its confirm is the destructive button. */
function RemoveDialog({
  finalFocus,
  onCancel,
  onConfirm,
  onOpenChange,
  online,
  open,
}: RemoveDialogProps) {
  const offlineId = useId();
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent finalFocus={finalFocus} showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Remover o cliente desta venda?</DialogTitle>
          <DialogDescription>
            A venda fica sem cliente. Os valores da venda não mudam e a remoção
            fica no histórico do cliente da venda.
          </DialogDescription>
        </DialogHeader>
        {online ? null : <OfflineReason id={offlineId} />}
        <DialogFooter>
          <Button onClick={onCancel} type="button" variant="outline">
            Manter cliente
          </Button>
          <Button
            {...connectionControlProps(online, offlineId)}
            onClick={online ? onConfirm : undefined}
            type="button"
            variant="destructive"
          >
            Remover cliente
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type BaseUIKeyboardEvent = Parameters<
  NonNullable<ComponentProps<typeof ComboboxInput>["onKeyDown"]>
>[0];

// only what the person types: Base UI also writes the field when it closes
const TYPING_REASONS = new Set(["input-change"]);
const SEARCH_EXAMPLE = "Nome, telefone ou e-mail";
// the same width as the searches of Clientes and Produtos
const EXAMPLE_BELOW_REM = 15;
const customerName = (customer: CustomerOption) => customer.name;
const sameCustomer = (left: CustomerOption, right: CustomerOption) =>
  left.id === right.id;

function CustomerOptionText({ option }: { option: CustomerOption }) {
  const contact = customerContact(option);
  return (
    <>
      <span className={NAME_CLASS}>{option.name}</span>
      {contact ? (
        <span className={`${SUPPORT_CLASS} [overflow-wrap:anywhere]`}>
          {contact}
        </span>
      ) : null}
    </>
  );
}

interface CustomerSearchProps {
  disabled: boolean;
  onChange: (customerId: string) => void;
  /** "Novo cliente" inside the list of a search with no match; absent for who cannot register a customer. */
  onNewCustomer: (() => void) | undefined;
  onTyped: (text: string) => void;
  options: CustomerOption[];
  selectedId: string;
  typed: string;
}

/**
 * The customer typed by name, phone or e-mail, in the search field of the variant picker: the list opens on a touch,
 * on typing or on ArrowDown and is filtered on the device (`filterCustomers`). Only a suggestion picks a customer:
 * typing over the one picked drops it, so what is sent is always what the field says.
 */
function CustomerSearch({
  disabled,
  onChange,
  onNewCustomer,
  onTyped,
  options,
  selectedId,
  typed,
}: CustomerSearchProps) {
  const [open, setOpen] = useState(false);
  const groupRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const newCustomerRef = useRef<HTMLButtonElement>(null);
  const clearRef = useRef<HTMLButtonElement>(null);
  const fieldId = "sale-customer-select";
  const contactId = `${fieldId}-contact`;
  const labelId = `${fieldId}-label`;
  const selected = options.find((option) => option.id === selectedId) ?? null;
  const contact = selected ? customerContact(selected) : "";
  // with a customer picked the field holds its name, which is no search: the list opens whole
  const found = selected ? options : filterCustomers(options, typed);
  const text = selected ? selected.name : typed;
  const { hintId, placeholder } = useNarrowHint(
    inputRef,
    SEARCH_EXAMPLE,
    EXAMPLE_BELOW_REM
  );
  // with a customer picked the contact takes the place of the example
  const exampleId = selected ? undefined : hintId;

  const handleInputValue = useCallback(
    (value: string, details: { reason: string }) => {
      if (TYPING_REASONS.has(details.reason)) {
        onTyped(value);
        onChange("");
      }
    },
    [onChange, onTyped]
  );
  const handleValue = useCallback(
    (option: CustomerOption | null) => {
      onTyped("");
      onChange(option?.id ?? "");
    },
    [onChange, onTyped]
  );
  const handleOpenChange = useCallback(
    (
      next: boolean,
      details: { cancel: () => void; event: Event; reason: string }
    ) => {
      if (isSearchClearPress(details, clearRef.current)) {
        details.cancel();
        return;
      }
      setOpen(next);
    },
    []
  );
  // as erasing the text does: the pick goes with it
  const handleClear = useCallback(() => {
    inputRef.current?.focus();
    onTyped("");
    onChange("");
  }, [onChange, onTyped]);
  const handleKeyDown = useCallback(
    (event: BaseUIKeyboardEvent) => {
      // Enter chooses the highlighted suggestion and never sends the dialog from the search field
      if (event.key === "Enter") {
        event.preventDefault();
      }
      // closed, Base UI would empty the field and keep the Esc: it belongs to the dialog, which keeps the choice
      if (event.key === "Escape" && !open) {
        event.preventBaseUIHandler();
      }
      // The popup is portaled: the browser's Tab goes on past it and closes the list on the way
      const inList = open ? newCustomerRef.current : null;
      if (event.key === "Tab" && !event.shiftKey && inList) {
        event.preventDefault();
        inList.focus();
      }
    },
    [open]
  );
  // Leaving the button, the field takes the focus first; Tab forward is let through and goes on from the input
  const handleNewCustomerKeyDown = useCallback((event: KeyboardEvent) => {
    if (event.key === "Tab" || event.key === "Escape") {
      if (event.shiftKey) {
        event.preventDefault();
      }
      inputRef.current?.focus();
    }
  }, []);
  // closed first: the list would stay open under the form
  const handleNewCustomer = useCallback(() => {
    setOpen(false);
    onNewCustomer?.();
  }, [onNewCustomer]);

  return (
    <Field>
      <FieldLabel htmlFor={fieldId} id={labelId}>
        Cliente
      </FieldLabel>
      <Combobox
        autoHighlight
        disabled={disabled}
        filter={null}
        inputValue={text}
        isItemEqualToValue={sameCustomer}
        items={found}
        itemToStringLabel={customerName}
        onInputValueChange={handleInputValue}
        onOpenChange={handleOpenChange}
        onValueChange={handleValue}
        open={open}
        value={selected}
      >
        <InputGroup ref={groupRef}>
          <InputGroupAddon>
            <SearchIcon aria-hidden="true" />
          </InputGroupAddon>
          <ComboboxInput
            aria-describedby={describedByIds(
              contact ? contactId : undefined,
              exampleId
            )}
            autoComplete="off"
            className={SEARCH_CANCEL_HIDDEN_CLASS}
            // cheap to type again: only a customer picked holds the swap of the build (pwa/swap-guard.ts)
            data-swap-ignore=""
            id={fieldId}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            ref={inputRef}
            type="search"
          />
          {text === "" ? null : (
            <SearchClearButton
              disabled={disabled}
              onClick={handleClear}
              onMouseDown={keepSearchFocus}
              ref={clearRef}
            />
          )}
        </InputGroup>
        <ComboboxContent anchor={groupRef}>
          <ComboboxEmpty>
            <div className="grid justify-items-start gap-2">
              <p className="min-w-0 [overflow-wrap:anywhere]">
                Nenhum cliente com “{typed.trim()}”.
              </p>
              {onNewCustomer ? (
                <Button
                  onClick={handleNewCustomer}
                  onKeyDown={handleNewCustomerKeyDown}
                  ref={newCustomerRef}
                  type="button"
                  variant="outline"
                >
                  Novo cliente
                </Button>
              ) : null}
            </div>
          </ComboboxEmpty>
          <ComboboxList aria-labelledby={labelId}>
            {(option: CustomerOption) => (
              <ComboboxItem key={option.id} value={option}>
                <CustomerOptionText option={option} />
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <SearchHint id={exampleId}>{SEARCH_EXAMPLE}</SearchHint>
      {contact ? (
        <FieldDescription className="[overflow-wrap:anywhere]" id={contactId}>
          {contact}
        </FieldDescription>
      ) : null}
    </Field>
  );
}

interface PickerProps {
  disabled: boolean;
  /** The "Novo cliente" under the field: the focus comes back to it when the form closes. */
  newCustomerRef: Ref<HTMLButtonElement>;
  onChange: (customerId: string) => void;
  /** Absent for who cannot register a customer: there is no "Novo cliente". */
  onNewCustomer: ((searched: string) => void) | undefined;
  onRetry: () => void;
  selectedId: string;
  view: PickerView;
}

function PickerContent({
  disabled,
  onBlur,
  onChange,
  onFocus,
  onNewCustomer,
  onRetry,
  onTyped,
  selectedId,
  typed,
  view,
}: Omit<PickerProps, "newCustomerRef" | "onNewCustomer"> &
  Pick<CustomerSearchProps, "onNewCustomer" | "onTyped" | "typed"> &
  Pick<ComponentProps<typeof ReadErrorNotice>, "onBlur" | "onFocus">) {
  if (view.kind === "loading") {
    return <StatusLine>{view.message}</StatusLine>;
  }
  if (view.kind === "error") {
    return (
      <ReadErrorNotice
        message={view.message}
        onBlur={onBlur}
        onFocus={onFocus}
        onRetry={onRetry}
      />
    );
  }
  if (view.kind === "empty") {
    return (
      <StatusLine>
        {view.message}{" "}
        <TextLink className="text-foreground" href={view.href} inline>
          Abrir clientes
        </TextLink>
      </StatusLine>
    );
  }
  return (
    <CustomerSearch
      disabled={disabled}
      onChange={onChange}
      onNewCustomer={onNewCustomer}
      onTyped={onTyped}
      options={view.options}
      selectedId={selectedId}
      typed={typed}
    />
  );
}

/**
 * The list of customers, in a box that stays while it is read again: "Tentar novamente" leaves the page on the touch
 * and the focus goes to the box, inside the dialog, instead of falling on the body. The box lives only while the dialog
 * is open, so a focus held in an earlier opening is never carried to the next one.
 */
function CustomerPicker({
  newCustomerRef,
  onNewCustomer,
  ...props
}: PickerProps) {
  const focus = useFocusTitleWhenGone<HTMLDivElement>(
    props.view.kind === "error"
  );
  const [typed, setTyped] = useState("");
  // with a customer picked the field holds its name, which is no search
  const searched = props.selectedId ? "" : typed;
  const listRead = props.view.kind === "ready" || props.view.kind === "empty";
  const handleNew = useCallback(
    () => onNewCustomer?.(searched),
    [onNewCustomer, searched]
  );
  return (
    // A named box for the focus to land on, not a form section: no fieldset (it would also switch the retry button off).
    // biome-ignore lint/a11y/useSemanticElements: see above
    <div
      aria-label="Lista de clientes"
      className="focus-ring grid gap-2 rounded-sm"
      ref={focus.title}
      role="group"
      tabIndex={-1}
    >
      <PickerContent
        {...props}
        onBlur={focus.onBlur}
        onFocus={focus.onFocus}
        onNewCustomer={onNewCustomer ? handleNew : undefined}
        onTyped={setTyped}
        typed={typed}
      />
      {onNewCustomer && listRead ? (
        <Button
          className="md:justify-self-start"
          disabled={props.disabled}
          onClick={handleNew}
          ref={newCustomerRef}
          type="button"
          variant="outline"
        >
          Novo cliente
        </Button>
      ) : null}
    </div>
  );
}

interface LinkDataInput {
  onSaved: ((message: string) => void) | undefined;
  organizationId: string;
  saleId: string;
}

/** Reads the link of the sale, the customers and the current customer, and sends the three commands. */
function useLinkData({ onSaved, organizationId, saleId }: LinkDataInput) {
  const [state, setState] = useState(initialLinkPanelState);
  // a customer picked and not linked yet (it is cleared when the link is saved)
  useHoldSwap(state.selectedCustomerId !== "");
  const inFlight = useRef<boolean>(false);
  const linkSequence = useRef<RequestSequence>({ current: 0 });
  const customersSequence = useRef<RequestSequence>({ current: 0 });
  const currentCustomerSequence = useRef<RequestSequence>({ current: 0 });
  const newestLink = useRef<NewestRead | null>(null);
  const newestCustomers = useRef<NewestRead | null>(null);
  const mounted = useRef<boolean>(true);
  useEffect(() => {
    mounted.current = true;
    const sequences = [
      linkSequence,
      customersSequence,
      currentCustomerSequence,
    ];
    return () => {
      mounted.current = false;
      for (const sequence of sequences) {
        nextRequestToken(sequence.current);
      }
    };
  }, []);

  /** False only when the newest read failed; a read overtaken by a newer one answers with the newer one's result. */
  const loadLink = useCallback((): Promise<boolean> => {
    const token = nextRequestToken(linkSequence.current);
    setState(linkLoading);
    const read = (async (): Promise<boolean> => {
      try {
        const link = await readWithRetry(
          (signal) =>
            orpcClient.sale.getCustomerLink(
              { organizationId, saleId },
              { signal }
            ),
          { isCurrent: () => isLatestRequest(linkSequence.current, token) }
        );
        if (isLatestRequest(linkSequence.current, token)) {
          setState((current) => linkLoaded(current, link));
          return true;
        }
      } catch (error) {
        if (isLatestRequest(linkSequence.current, token)) {
          setState((current) => linkLoadFailed(current, error));
          return false;
        }
      }
      return overtakenResult(newestLink.current, token, mounted.current);
    })();
    newestLink.current = { promise: read, token };
    return read;
  }, [organizationId, saleId]);

  /** Same contract as loadLink, for the customer list. */
  const loadCustomers = useCallback((): Promise<boolean> => {
    const token = nextRequestToken(customersSequence.current);
    setState(customersLoading);
    const read = (async (): Promise<boolean> => {
      try {
        const result = await readWithRetry(
          (signal) =>
            orpcClient.customer.list(
              { organizationId, status: "all" },
              { signal }
            ),
          { isCurrent: () => isLatestRequest(customersSequence.current, token) }
        );
        if (isLatestRequest(customersSequence.current, token)) {
          setState((current) => customersLoaded(current, result.customers));
          return true;
        }
      } catch (error) {
        if (isLatestRequest(customersSequence.current, token)) {
          setState((current) => customersLoadFailed(current, error));
          return false;
        }
      }
      return overtakenResult(newestCustomers.current, token, mounted.current);
    })();
    newestCustomers.current = { promise: read, token };
    return read;
  }, [organizationId]);

  const loadCurrentCustomer = useCallback(
    async (customerId: string) => {
      const token = nextRequestToken(currentCustomerSequence.current);
      setState((current) => currentCustomerLoading(current, customerId));
      try {
        const customer = await readWithRetry(
          (signal) =>
            orpcClient.customer.get(
              { id: customerId, organizationId },
              { signal }
            ),
          {
            isCurrent: () =>
              isLatestRequest(currentCustomerSequence.current, token),
          }
        );
        if (isLatestRequest(currentCustomerSequence.current, token)) {
          setState((current) => currentCustomerLoaded(current, customer));
        }
      } catch (error) {
        if (isLatestRequest(currentCustomerSequence.current, token)) {
          setState((current) =>
            currentCustomerLoadFailed(current, customerId, error)
          );
        }
      }
    },
    [organizationId]
  );

  useEffect(() => {
    loadLink().catch(() => undefined);
  }, [loadLink]);

  const linkedCustomerId = currentCustomerId(state);
  useEffect(() => {
    if (linkedCustomerId !== null) {
      loadCurrentCustomer(linkedCustomerId).catch(() => undefined);
    }
  }, [linkedCustomerId, loadCurrentCustomer]);

  const needsCustomerList =
    historyNeedsCustomerList(state) && state.customers.status === "idle";
  useEffect(() => {
    if (needsCustomerList) {
      loadCustomers().catch(() => undefined);
    }
  }, [needsCustomerList, loadCustomers]);

  /** Sends the action; true when the link was saved (the dialog that asked closes only then). */
  const handleAction = useCallback(
    async (action: LinkAction): Promise<boolean> => {
      if (inFlight.current) {
        return false;
      }
      const result = buildLinkCommand(state, action, {
        organizationId,
        saleId,
      });
      if (!result.ok) {
        setState((current) => rejectLinkCommand(current, result.message));
        return false;
      }
      inFlight.current = true;
      setState((current) => beginLinkSubmission(current, action));
      try {
        const change = await sendCommand(result.command);
        nextRequestToken(linkSequence.current);
        setState((current) => linkSubmitted(current, action, change));
        const saved = submissionView(linkSubmitted(state, action, change));
        if (saved.message !== null) {
          onSaved?.(saved.message);
        }
        return true;
      } catch (error) {
        const failure = mapLinkError(error);
        const reads: Promise<boolean>[] = [];
        if (failure.reloadLink) {
          reads.push(loadLink());
        }
        if (failure.reloadCustomers) {
          reads.push(loadCustomers());
        }
        const results = await Promise.all(reads);
        setState((current) =>
          linkSubmitRefused(
            current,
            failureAfterReads(failure, results.every(Boolean))
          )
        );
        return false;
      } finally {
        inFlight.current = false;
      }
    },
    [loadCustomers, loadLink, onSaved, organizationId, saleId, state]
  );
  const handleSelect = useCallback(
    (customerId: string) =>
      setState((current) => selectCustomer(current, customerId)),
    []
  );
  const handleChosen = useCallback((customer: CustomerReadModel) => {
    // a read of the list started before may not have it
    nextRequestToken(customersSequence.current);
    setState((current) => customerPicked(current, customer));
  }, []);
  const handleRetryName = useCallback(() => {
    if (linkedCustomerId !== null) {
      loadCurrentCustomer(linkedCustomerId).catch(() => undefined);
    }
  }, [linkedCustomerId, loadCurrentCustomer]);

  const handleRefresh = useCallback(() => {
    loadLink().catch(() => undefined);
    if (linkedCustomerId !== null) {
      loadCurrentCustomer(linkedCustomerId).catch(() => undefined);
    }
  }, [linkedCustomerId, loadCurrentCustomer, loadLink]);

  return {
    handleAction,
    handleChosen,
    handleRefresh,
    handleRetry: loadLink,
    handleRetryName,
    handleSelect,
    linkedCustomerId,
    loadCustomers,
    state,
  };
}

/**
 * The customer of one sale and what can be done with it: the data (`useLinkData`) and the two dialogs that act on it,
 * the choice (associate or change: a form dialog that picks the customer and sends it) and the question that comes
 * before removing. Whoever draws the buttons, a card or a menu, calls `openChoice` and `askRemove`. The customer picked
 * and not linked is dropped once the dialog has closed, not while it fades.
 */
export function useSaleCustomerLink(input: {
  /**
   * The sale just confirmed: the choice opens at once, before the link is read, and while the sale never had a customer
   * there is nothing on the page but the button that opens it.
   */
  afterSale?: boolean;
  /** Called with the sentence of the result once the link was saved. */
  onSaved?: (message: string) => void;
  organizationId: string;
  saleId: string;
}) {
  const data = useLinkData({
    onSaved: input.onSaved,
    organizationId: input.organizationId,
    saleId: input.saleId,
  });
  const {
    handleAction,
    handleChosen,
    handleRefresh,
    handleRetry,
    handleRetryName,
    handleSelect,
    linkedCustomerId,
    loadCustomers,
    state,
  } = data;
  const [choosing, setChoosing] = useState(false);
  const [asking, setAsking] = useState<LinkAction>("assign");
  // the sale got or lost its customer with the dialog open, and the dialog's words followed
  const [changedWhileOpen, setChangedWhileOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const afterSale = input.afterSale ?? false;
  const online = useConnectionOnline();
  const chooseButtonRef = useRef<HTMLButtonElement>(null);
  // once true it stays: a link that cannot be read again must not turn the card of a customer back into the button
  const [hadCustomer, setHadCustomer] = useState(false);
  if (
    !hadCustomer &&
    state.link.status === "ready" &&
    state.link.value.current.version > 0
  ) {
    setHadCustomer(true);
  }
  const buttonOnly = afterSale && !hadCustomer;
  const currentView = currentCustomerView(state);
  // "Tentar novamente" of the link leaves the page on the touch: the focus goes to the line of the name, which is drawn while it reads
  const linkRetryFocus = useFocusTitleWhenGone<HTMLElement>(
    currentView.kind === "error"
  );
  const nameLine = linkRetryFocus.title;
  const hintId = useId();
  const newCustomer = useSaleNewCustomer({
    choosing,
    currentCustomerId: linkedCustomerId,
    onChosen: handleChosen,
    organizationId: input.organizationId,
  });
  const { clearNotice, discardDraft } = newCustomer;
  const actions = availableActions(state);
  const chooseAction = actions.find((action) => action.action !== "unassign");
  const removeAction = actions.find((action) => action.action === "unassign");
  const status = submissionView(state);
  const dialogAction = chooseAction ?? (buttonOnly ? UNREAD_ASSIGN : undefined);

  // a customer the card was not showing (given elsewhere, or saved with the answer lost): "Associar" would change it unseen
  const alreadyTaken =
    afterSale &&
    !changedWhileOpen &&
    asking === "assign" &&
    chooseAction?.action === "reassign";
  // never while sending; the save closes the dialog in the render of its result, so it fades with the words it was sent
  // with, and a success still on screen is an earlier one
  if (
    choosing &&
    !alreadyTaken &&
    status.kind !== "submitting" &&
    chooseAction &&
    chooseAction.action !== asking
  ) {
    setAsking(chooseAction.action);
    setChangedWhileOpen(true);
  }
  const namesCurrent = changedWhileOpen && asking === "reassign";
  const unnamed = namesCurrent && currentView.kind !== "customer";

  const openChoice = useCallback(() => {
    if (chooseAction) {
      setAsking(chooseAction.action);
    }
    setChangedWhileOpen(false);
    setChoosing(true);
    if (state.link.status === "error") {
      handleRetry().catch(() => undefined);
    }
    loadCustomers().catch(() => undefined);
  }, [chooseAction, handleRetry, loadCustomers, state.link.status]);
  // not through openChoice, which changes on every render; the link is being read since the mount
  useEffect(() => {
    if (afterSale) {
      setChoosing(true);
      loadCustomers().catch(() => undefined);
    }
  }, [afterSale, loadCustomers]);
  useEffect(() => {
    if (alreadyTaken) {
      setChoosing(false);
    }
  }, [alreadyTaken]);
  // only "Cancelar" throws away the customer picked (once the dialog has closed) and what was typed in the form of a
  // new one; Esc and "Fechar" keep both
  const discard = useRef<boolean>(false);
  const cancelChoice = useCallback(() => {
    discard.current = true;
    discardDraft();
    setChoosing(false);
  }, [discardDraft]);
  const dismissChoice = useCallback(() => setChoosing(false), []);
  // the dialog is not drawn without an action (the link could not be read again): without this it would open by itself
  // when a later read works; the customer picked stays, as in Esc and "Fechar"
  const dialogDrawn = dialogAction !== undefined;
  useEffect(() => {
    if (!dialogDrawn) {
      setChoosing(false);
    }
  }, [dialogDrawn]);
  const choiceClosed = useCallback(() => {
    if (discard.current) {
      discard.current = false;
      handleSelect("");
    }
  }, [handleSelect]);
  const submitChoice = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      // off until a customer is picked and there is a connection: the button says why, and Enter on it sends nothing
      if (!(chooseAction?.enabled && online) || unnamed) {
        return;
      }
      clearNotice();
      // what the button said, never another action the sale came to allow
      if (await handleAction(asking)) {
        setChoosing(false);
      }
    },
    [asking, chooseAction, clearNotice, handleAction, online, unnamed]
  );
  const askRemove = useCallback(() => setRemoving(true), []);
  const cancelRemove = useCallback(() => setRemoving(false), []);
  const confirmRemove = useCallback(() => {
    setRemoving(false);
    handleAction("unassign").catch(() => undefined);
  }, [handleAction]);
  const retryName = useCallback(() => {
    nameLine.current?.focus();
    handleRetryName();
  }, [handleRetryName]);
  /** "Tentar novamente" inside the choice: whichever of its two reads failed. */
  const retryChoice = useCallback(() => {
    if (state.link.status === "error") {
      handleRetry().catch(() => undefined);
    }
    if (state.customers.status === "error") {
      loadCustomers().catch(() => undefined);
    }
  }, [handleRetry, loadCustomers, state.customers.status, state.link.status]);

  return {
    afterSale,
    asking,
    askRemove,
    buttonOnly,
    cancelChoice,
    cancelRemove,
    choiceClosed,
    chooseAction,
    chooseButtonRef,
    choosing,
    confirmRemove,
    currentView,
    dialogAction,
    dismissChoice,
    handleRefresh,
    handleRetry,
    handleSelect,
    hintId,
    history: historyRows(state),
    linkedCustomerId,
    linkRetryFocus,
    nameLine,
    namesCurrent,
    newCustomer,
    online,
    openChoice,
    picker: pickerView(state),
    ready: state.link.status === "ready",
    removeAction,
    removing,
    rereadName: handleRetryName,
    retryChoice,
    retryName,
    setRemoving,
    state,
    status,
    submitChoice,
  };
}

export type SaleCustomerLink = ReturnType<typeof useSaleCustomerLink>;

type DialogFinalFocus = ComponentProps<typeof DialogContent>["finalFocus"];

/** What the last attempt said, when it did not go through and no dialog is drawn to say it (the dialog goes with the link that could not be read again). */
export function CustomerSaveError({ link }: { link: SaleCustomerLink }) {
  if (link.status.kind !== "error" || (link.choosing && link.dialogAction)) {
    return null;
  }
  return <ResultAlert tone="error">{link.status.message}</ResultAlert>;
}

/** The two dialogs of the customer, which open from the buttons of the card or from the items of the menu. */
export function CustomerDialogs({
  finalFocus,
  link,
}: {
  finalFocus?: DialogFinalFocus;
  link: SaleCustomerLink;
}) {
  const submitting = link.status.kind === "submitting";
  return (
    <>
      {link.dialogAction ? (
        <ChooseDialog
          action={link.dialogAction}
          asking={link.asking}
          current={
            link.namesCurrent
              ? { onRetry: link.rereadName, view: link.currentView }
              : null
          }
          error={
            link.choosing && link.status.kind === "error"
              ? link.status.message
              : null
          }
          // opened from the mount, the dialog has no earlier button to give the focus back to
          finalFocus={
            finalFocus ?? (link.afterSale ? link.chooseButtonRef : undefined)
          }
          hintId={link.hintId}
          newCustomer={link.newCustomer}
          onCancel={link.cancelChoice}
          onClosed={link.choiceClosed}
          onDismiss={link.dismissChoice}
          onSubmit={link.submitChoice}
          online={link.online}
          open={link.choosing}
          picker={
            <CustomerPicker
              disabled={submitting}
              newCustomerRef={link.newCustomer.buttonRef}
              onChange={link.handleSelect}
              onNewCustomer={
                link.newCustomer.allowed ? link.newCustomer.openForm : undefined
              }
              onRetry={link.retryChoice}
              selectedId={link.state.selectedCustomerId}
              view={link.picker}
            />
          }
          submitting={submitting}
        />
      ) : null}
      <RemoveDialog
        finalFocus={finalFocus}
        onCancel={link.cancelRemove}
        onConfirm={link.confirmRemove}
        onOpenChange={link.setRemoving}
        online={link.online}
        open={link.removing}
      />
    </>
  );
}

/** The buttons of the card: associate or change, and remove. */
function CustomerButtons({ link }: { link: SaleCustomerLink }) {
  const offlineId = useId();
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-3">
        {link.dialogAction ? (
          <ChooseButton
            action={link.dialogAction}
            busy={link.status.kind === "submitting"}
            onChoose={link.openChoice}
            online={link.online}
            reasonId={offlineId}
            ref={link.chooseButtonRef}
            variant={link.buttonOnly ? "outline" : "default"}
          />
        ) : null}
        {link.removeAction ? (
          <RemoveButton
            action={link.removeAction}
            hintId={link.hintId}
            onAsk={link.askRemove}
            online={link.online}
            reasonId={offlineId}
          />
        ) : null}
      </div>
      {link.online ? null : <OfflineReason id={offlineId} />}
    </div>
  );
}

/** The title of the list of versions of the customer of a sale, the same in the panel and in the detail. */
export const CUSTOMER_HISTORY_TITLE = "Histórico do cliente da venda";

/** The rows of the history of the customer of the sale, newest first: the list alone, under a title the caller draws. */
function CustomerHistoryRows({ link }: { link: SaleCustomerLink }) {
  return (
    <ol className="grid gap-2">
      {link.history.map((row) => (
        <li
          className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 border-border border-t pt-2 text-support [overflow-wrap:anywhere] first:border-t-0 first:pt-0"
          key={row.key}
        >
          <span className="text-pretty">
            <span className="text-muted-foreground tabular-nums">
              {row.dateText}
            </span>
            {" · "}
            {row.text}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * The versions of the customer of the sale, newest first: one title and one list wherever it is drawn. `framed` is
 * the block of its own of the detail; without it the history is a sub-heading inside the block of the panel.
 */
export function CustomerHistory({
  framed = false,
  level = 3,
  link,
}: {
  framed?: boolean;
  level?: 3 | 4;
  link: SaleCustomerLink;
}) {
  const SubHeading = `h${level}` as const;
  if (link.history.length === 0) {
    return null;
  }
  if (framed) {
    return (
      <Block aria-labelledby="sale-attribution-title">
        <BlockHeader
          id="sale-attribution-title"
          title={CUSTOMER_HISTORY_TITLE}
        />
        <BlockPanel>
          <CustomerHistoryRows link={link} />
        </BlockPanel>
      </Block>
    );
  }
  return (
    <div className="grid gap-2">
      <SubHeading className="font-medium">{CUSTOMER_HISTORY_TITLE}</SubHeading>
      <CustomerHistoryRows link={link} />
    </div>
  );
}

interface SaleCustomerPanelProps {
  /**
   * Inside the card of the sale just confirmed: no card of its own and, as `useSaleCustomerLink` says, the choice
   * first. Without it the panel has its own block.
   */
  afterSale?: boolean;
  headingLevel: 2 | 3;
  organizationId: string;
  saleId: string;
}

/** The line that names the current customer, or why it cannot, and the summary of that customer. */
function CurrentCustomer({ link }: { link: SaleCustomerLink }) {
  const { currentView } = link;
  const nameLineGone = useFocusTitleWhenGone<HTMLDivElement>(
    currentView.kind !== "error"
  );
  return (
    <>
      {/* The line of the name goes with the notice when the read fails again: the focus it held lands on this box, which stays, so it needs a name. No fieldset: it would also switch the retry button off. */}
      {/* biome-ignore lint/a11y/useSemanticElements: see above */}
      <div
        aria-label={CUSTOMER_PANEL_TITLE}
        className="focus-ring rounded-sm"
        ref={nameLineGone.title}
        role="group"
        tabIndex={-1}
      >
        {currentView.kind === "error" ? (
          <ReadErrorNotice
            message={currentView.label}
            onBlur={link.linkRetryFocus.onBlur}
            onFocus={link.linkRetryFocus.onFocus}
            onRetry={link.handleRetry}
          />
        ) : (
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-0.5">
              <dt className={SUPPORT_CLASS}>Cliente atual</dt>
              {/* Only watches where the focus is, so it can follow the line when it leaves. */}
              {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: see above */}
              <dd
                className={
                  currentView.kind === "customer-error"
                    ? "focus-ring grid justify-items-start gap-2 rounded-sm text-destructive"
                    : `focus-ring rounded-sm ${NAME_CLASS}`
                }
                onBlur={nameLineGone.onBlur}
                onFocus={nameLineGone.onFocus}
                ref={link.nameLine}
                tabIndex={-1}
              >
                <span role="status">
                  {currentView.kind === "customer-error"
                    ? withoutRetryAsk(currentView.label)
                    : currentView.label}
                </span>
                {currentView.kind === "customer-error" ? (
                  <RetryButton onClick={link.retryName} />
                ) : null}
              </dd>
            </div>
            {currentView.detail ? (
              <div className="grid gap-0.5">
                <dt className={SUPPORT_CLASS}>Situação</dt>
                <dd>{currentView.detail}</dd>
              </div>
            ) : null}
          </dl>
        )}
      </div>
      <CurrentCustomerSummary
        customerId={link.linkedCustomerId}
        load={link.state.currentCustomer}
      />
    </>
  );
}

/** What the panel says once its title is drawn: the current customer, the buttons, the status and the history. */
function CustomerPanelBody({
  headingLevel,
  link,
}: {
  headingLevel: 2 | 3;
  link: SaleCustomerLink;
}) {
  const { buttonOnly, status } = link;
  return (
    <>
      {buttonOnly ? null : <CurrentCustomer link={link} />}
      {link.ready || buttonOnly ? (
        <>
          <CustomerButtons link={link} />
          <CustomerDialogs link={link} />
        </>
      ) : null}
      <CustomerSaveError link={link} />
      {/* on the page from the start, so that what it comes to say is announced; empty, it takes no room */}
      <div aria-live="polite" className="empty:absolute" role="status">
        {status.kind === "success" || status.kind === "submitting" ? (
          <p
            className={
              status.kind === "success"
                ? "font-medium"
                : "text-muted-foreground"
            }
          >
            {status.message}
          </p>
        ) : null}
      </div>
      <CustomerHistory level={headingLevel === 2 ? 3 : 4} link={link} />
      {link.ready && link.history.length === 0 && !buttonOnly ? (
        <p className={SUPPORT_CLASS}>
          Ainda não há histórico: esta venda nunca teve cliente associado.
        </p>
      ) : null}
    </>
  );
}

/**
 * Attribution of one confirmed sale to a customer. It never changes the sale's
 * values: every change is a new version in a separate history.
 */
export function SaleCustomerPanel({
  afterSale = false,
  headingLevel,
  organizationId,
  saleId,
}: SaleCustomerPanelProps) {
  const link = useSaleCustomerLink({ afterSale, organizationId, saleId });
  const note = <p className={SUPPORT_CLASS}>{VALUES_UNCHANGED_NOTE}</p>;
  if (!afterSale) {
    return (
      <Block aria-labelledby="sale-customer-title">
        <BlockHeader
          id="sale-customer-title"
          level={headingLevel}
          title={CUSTOMER_PANEL_TITLE}
        />
        <BlockPanel>
          {note}
          <CustomerPanelBody headingLevel={headingLevel} link={link} />
        </BlockPanel>
      </Block>
    );
  }
  return (
    <section
      aria-labelledby={link.buttonOnly ? undefined : "sale-customer-title"}
      className="grid w-full gap-4"
    >
      {link.buttonOnly ? null : (
        <div className="grid gap-1">
          <Heading
            id="sale-customer-title"
            level={headingLevel}
            title={CUSTOMER_PANEL_TITLE}
          />
          {note}
        </div>
      )}
      <CustomerPanelBody headingLevel={headingLevel} link={link} />
    </section>
  );
}
