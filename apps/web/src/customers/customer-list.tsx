import type { CustomerReadModel } from "@polaris/contracts";
import UsersIcon from "lucide-react/dist/esm/icons/users";
import { type MouseEvent, type ReactNode, useCallback, useState } from "react";
import { describedByIds } from "@/lib/described-by";
import { cn } from "@/lib/utils";
import { Badge } from "@/ui/badge";
import { Button } from "@/ui/button";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/ui/dropdown-menu";
import { EmptyState } from "@/ui/empty-state";
import { InlineConfirm } from "@/ui/inline-confirm";
import { ListBlock } from "@/ui/list-block";
import { ListNoResult } from "@/ui/list-notice";
import { RowMenu } from "@/ui/row-menu";
import { RowInitials } from "@/ui/row-tile";
import { RowSkeleton } from "@/ui/skeleton";
import {
  OPENABLE_ROW_CLASS,
  REGISTRY_LIST_WIDTH,
  ROW_BODY_CLASS,
  ROW_TEXT_CLASS,
  RowOpenButton,
} from "../catalog/screen-parts";
import type { PendingCustomer } from "../offline/customer-create";
import type { PendingCustomerUpdate } from "../offline/customer-update";
import { ResolveInAttentionLink } from "../offline/resolve-in-attention-link";
import {
  type CustomerAction,
  type CustomerListStatus,
  customerInitials,
  customerStatusLabel,
  formatCustomerPhone,
  lockedReasonFor,
  syncStateLabel,
} from "./customers-model";
import { lastPurchaseRowText } from "./last-purchase";
import { NAME_CLASS, SUPPORT_CLASS } from "@/ui/title-class";

interface RowActions {
  onAnonymize: (customer: CustomerReadModel) => void;
  onArchive: (customer: CustomerReadModel) => void;
  /** The confirmation of "Anonimizar" opened in a row. */
  onAskAnonymize?: (() => void) | undefined;
  onEdit: (customer: CustomerReadModel) => void;
  onRestore: (customer: CustomerReadModel) => void;
  /** Opens the sales of the customer; absent for who cannot read sales. */
  onViewPurchases?: ((customer: CustomerReadModel) => void) | undefined;
}

interface CustomerMenuProps
  extends Omit<RowActions, "onAnonymize" | "onAskAnonymize" | "onEdit"> {
  customer: CustomerReadModel;
  /** Archive, restore and anonymize wait for the server: not confirmed yet, or no connection. */
  lifecycleLocked: boolean;
  onAskAnonymize: () => void;
  pending: boolean;
}

/** The actions of one customer that was not anonymized, besides editing it (the row itself opens it). */
function CustomerMenu({
  customer,
  lifecycleLocked,
  onArchive,
  onAskAnonymize,
  onRestore,
  onViewPurchases,
  pending,
}: CustomerMenuProps) {
  const handleArchive = useCallback(
    () => onArchive(customer),
    [customer, onArchive]
  );
  const handleRestore = useCallback(
    () => onRestore(customer),
    [customer, onRestore]
  );
  const handleViewPurchases = useCallback(
    () => onViewPurchases?.(customer),
    [customer, onViewPurchases]
  );
  return (
    <RowMenu
      disabled={pending}
      label={`Mais ações para ${customer.name}`}
      triggerProps={{ "data-customer-menu": "" }}
    >
      {/* only null is "no purchases": the device's copy does not know the last one, and says nothing */}
      {onViewPurchases && customer.lastPurchaseOn !== null ? (
        <DropdownMenuItem onClick={handleViewPurchases}>
          Ver compras
        </DropdownMenuItem>
      ) : null}
      {customer.status === "active" ? (
        <DropdownMenuItem disabled={lifecycleLocked} onClick={handleArchive}>
          Arquivar
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem disabled={lifecycleLocked} onClick={handleRestore}>
          Restaurar
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem
        disabled={lifecycleLocked}
        onClick={onAskAnonymize}
        variant="destructive"
      >
        Anonimizar…
      </DropdownMenuItem>
    </RowMenu>
  );
}

interface AnonymizeConfirmProps {
  customer: CustomerReadModel;
  disabled: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

function AnonymizeConfirm({
  customer,
  disabled,
  onCancel,
  onConfirm,
}: AnonymizeConfirmProps) {
  const opener = useCallback(
    () =>
      document.querySelector<HTMLElement>(
        `[data-customer-id="${customer.id}"] [data-customer-menu]`
      ),
    [customer.id]
  );
  return (
    <InlineConfirm
      action="a anonimização"
      busy={disabled}
      className="mb-2.5"
      confirmLabel="Anonimizar definitivamente"
      keepLabel="Manter cliente"
      object={customer.name}
      onConfirm={onConfirm}
      onKeep={onCancel}
      opener={opener}
    >
      Anonimizar remove o nome, o telefone, o{" "}
      <span className="whitespace-nowrap">e-mail</span> e as observações deste
      cliente. Não dá para desfazer. As vendas ligadas a ele continuam com os
      mesmos valores.
    </InlineConfirm>
  );
}

function pendingLabelFor(
  pendingAction: string | null,
  customerId: string
): string | null {
  const labels: Record<CustomerAction, string> = {
    anonymize: "Anonimizando…",
    archive: "Arquivando…",
    restore: "Restaurando…",
  };
  for (const [action, label] of Object.entries(labels)) {
    if (pendingAction === `${action}:${customerId}`) {
      return label;
    }
  }
  return null;
}

interface Contacts {
  email: string | null;
  phone: string | null;
}

/**
 * Each contact is an atom: as wide as the line allows (never wider), and only a contact wider than the whole line
 * breaks, at any character (an e-mail wider than the line breaks before the "@" first, see `EmailText`, and anywhere
 * only if a part still does not fit). Below 40 rem the phone and the e-mail are a line each, so no separator is left
 * hanging at the end of a line; from 40 rem they share the line, a gap apart, and the e-mail goes down only when it
 * does not fit. The line takes no clamp: it would hide the second line, which is where the last digit and the e-mail
 * go.
 */
const CONTACT_CLASS = "inline-block max-w-full [overflow-wrap:anywhere]";

/**
 * A break opportunity before the "@" makes a too-wide address break between user and domain; `overflow-wrap:anywhere`
 * stays as the net for a part that is longer than the line. The `<wbr>` adds no character, so the text, the accessible
 * name and what is copied stay the exact address.
 */
function EmailText({ email }: { email: string }) {
  const at = email.indexOf("@");
  if (at <= 0) {
    return email;
  }
  return (
    <>
      {email.slice(0, at)}
      <wbr />
      {email.slice(at)}
    </>
  );
}

interface ContactsLineProps {
  contacts: Contacts;
  /** The row's button describes itself by this line, so the line is out of the tree of the screen reader. */
  hidden: boolean;
  id: string;
}

interface RowTrailingProps {
  badge: ReactNode;
  /** The purchase text leaves the reading tree unless the row is only text (the customer was anonymized). */
  hidden: boolean;
  purchase: string | null;
  purchaseId: string;
}

/** The state badge and the last purchase: under the contacts on a narrow window, at the right corner from 40 rem. */
function RowTrailing({
  badge,
  hidden,
  purchase,
  purchaseId,
}: RowTrailingProps) {
  return (
    <span className="flex min-w-0 flex-col items-start gap-1 min-[40rem]:items-end">
      {badge}
      {purchase ? (
        <span
          aria-hidden={hidden ? true : undefined}
          className={SUPPORT_CLASS}
          data-last-purchase=""
          id={purchaseId}
        >
          {purchase}
        </span>
      ) : null}
    </span>
  );
}

function ContactsLine({ contacts, hidden, id }: ContactsLineProps) {
  return (
    <span
      aria-hidden={hidden ? true : undefined}
      className={cn(
        SUPPORT_CLASS,
        "flex flex-col min-[40rem]:flex-row min-[40rem]:flex-wrap min-[40rem]:gap-x-3"
      )}
      id={id}
    >
      {contacts.phone ? (
        <span className={CONTACT_CLASS}>{contacts.phone}</span>
      ) : null}
      {contacts.email ? (
        <span className={CONTACT_CLASS}>
          <EmailText email={contacts.email} />
        </span>
      ) : null}
    </span>
  );
}

interface CustomerMainProps {
  /** The phone, already formatted, and the e-mail: what the row writes under the name. */
  contacts: Contacts;
  customer: CustomerReadModel;
  locked: boolean;
  lockedReasonId: string | undefined;
  onEdit: (customer: CustomerReadModel) => void;
  pendingLabelId: string | undefined;
  /** The store's today: what "Última compra" counts from. */
  today: string;
}

/**
 * The circle, the name with its state and the contacts. They open the customer's form, as one button; an
 * anonymized customer cannot be edited, so they are only text.
 */
function CustomerMain({
  contacts,
  customer,
  locked,
  lockedReasonId,
  onEdit,
  pendingLabelId,
  today,
}: CustomerMainProps) {
  const handleOpen = useCallback(() => onEdit(customer), [customer, onEdit]);
  const isAnonymized = customer.anonymizedAt !== null;
  const supportId = `customer-support-${customer.id}`;
  const stateId = `customer-state-${customer.id}`;
  const purchaseId = `customer-purchase-${customer.id}`;
  const purchaseText = lastPurchaseRowText(customer.lastPurchaseOn, today);
  // the active tab already says "Ativo": the badge is for the other states
  const hasStateBadge = customer.status !== "active" || isAnonymized;
  const hasContacts = Boolean(contacts.phone || contacts.email);
  const content = (
    <>
      <RowInitials className="self-start">
        {customerInitials(customer.name)}
      </RowInitials>
      <span className={ROW_BODY_CLASS}>
        <span className={ROW_TEXT_CLASS}>
          <span className={NAME_CLASS}>
            {isAnonymized ? null : <span className="sr-only">Editar </span>}
            {customer.name}
          </span>
          {hasContacts ? (
            <ContactsLine
              contacts={contacts}
              hidden={!isAnonymized}
              id={supportId}
            />
          ) : null}
        </span>
        {hasStateBadge || purchaseText ? (
          <RowTrailing
            badge={
              hasStateBadge ? (
                <Badge
                  aria-hidden={isAnonymized ? undefined : true}
                  id={stateId}
                  variant={
                    customer.status === "archived" && !isAnonymized
                      ? "secondary"
                      : "outline"
                  }
                >
                  {customerStatusLabel(customer)}
                </Badge>
              ) : null
            }
            hidden={!isAnonymized}
            purchase={purchaseText}
            purchaseId={purchaseId}
          />
        ) : null}
      </span>
    </>
  );
  if (isAnonymized) {
    return (
      <>
        <div className="flex min-w-0 flex-1 items-center gap-3 py-2.5">
          {content}
        </div>
        <span aria-hidden="true" className="size-ctl-md shrink-0" />
      </>
    );
  }
  return (
    <RowOpenButton
      describedBy={describedByIds(
        hasContacts ? supportId : undefined,
        hasStateBadge ? stateId : undefined,
        purchaseText ? purchaseId : undefined,
        lockedReasonId,
        pendingLabelId
      )}
      locked={locked}
      onOpen={handleOpen}
    >
      {content}
    </RowOpenButton>
  );
}

interface CustomerRowNotesProps {
  isAnonymized: boolean;
  lockedReason: string | null;
  pendingLabel: string | null;
  pendingLabelId: string;
  reasonId: string;
  shownState: PendingCustomer | PendingCustomerUpdate | undefined;
  /** The waiting command is the creation (not an edit): it names the badge. */
  unconfirmedCreation: boolean;
}

/** Under the row, out of its button: the state of the send, the way to Pendências, the reasons and what runs. */
function CustomerRowNotes({
  isAnonymized,
  lockedReason,
  pendingLabel,
  pendingLabelId,
  reasonId,
  shownState,
  unconfirmedCreation,
}: CustomerRowNotesProps) {
  if (!(shownState || lockedReason || isAnonymized || pendingLabel)) {
    return null;
  }
  return (
    <div className="grid gap-0.5 pb-2.5 pl-12 max-[17.5rem]:pl-0">
      {shownState ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Badge
            data-sync-state={shownState.state}
            role="status"
            variant={
              shownState.state === "rejected" ? "destructive" : "outline"
            }
          >
            {syncStateLabel(shownState, !unconfirmedCreation)}
          </Badge>
          {shownState.state === "rejected" ? (
            <ResolveInAttentionLink className="w-fit text-support" />
          ) : null}
        </div>
      ) : null}
      {lockedReason ? (
        <p className={SUPPORT_CLASS} id={reasonId}>
          {lockedReason}
        </p>
      ) : null}
      {isAnonymized ? (
        <p className={SUPPORT_CLASS}>
          Dados pessoais removidos: não dá para editar nem restaurar; as vendas
          dele não mudam.
        </p>
      ) : null}
      {pendingLabel ? (
        <p className={SUPPORT_CLASS} id={pendingLabelId} role="status">
          {pendingLabel}
        </p>
      ) : null}
    </div>
  );
}

interface CustomerRowProps extends RowActions {
  customer: CustomerReadModel;
  /** The server cannot be reached: the actions that need it are off, and the notice at the top says why. */
  isOffline: boolean;
  /** Any action is running: the menus wait. */
  isPending: boolean;
  pendingAction: string | null;
  /** The customer was created on this device and the server has not confirmed it yet. */
  syncState: PendingCustomer | undefined;
  /** The store's today, in its own time zone. */
  today: string;
  /** An edit made on this device that the server has not confirmed yet. */
  updateState: PendingCustomerUpdate | undefined;
}

function CustomerRow({
  customer,
  isOffline,
  isPending,
  onAnonymize,
  onArchive,
  onAskAnonymize,
  onEdit,
  onRestore,
  onViewPurchases,
  pendingAction,
  syncState,
  today,
  updateState,
}: CustomerRowProps) {
  const [confirming, setConfirming] = useState(false);
  const isAnonymized = customer.anonymizedAt !== null;
  const shownState = syncState ?? updateState;
  const lockedReason = lockedReasonFor(syncState, updateState);
  const pendingLabel = pendingLabelFor(pendingAction, customer.id);
  const contacts = {
    email: customer.email,
    phone: customer.phone ? formatCustomerPhone(customer.phone) : null,
  };

  const reasonId = `customer-locked-${customer.id}`;
  const pendingLabelId = `customer-pending-${customer.id}`;
  const handleAsk = useCallback(() => {
    setConfirming(true);
    onAskAnonymize?.();
  }, [onAskAnonymize]);
  const handleCancel = useCallback(() => setConfirming(false), []);
  const handleConfirm = useCallback(() => {
    setConfirming(false);
    onAnonymize(customer);
  }, [customer, onAnonymize]);

  return (
    <ListBlock.Row
      className={cn("grid gap-0 py-0", isAnonymized ? "" : OPENABLE_ROW_CLASS)}
      data-customer-id={customer.id}
    >
      <div className="flex items-center gap-3">
        <CustomerMain
          contacts={contacts}
          customer={customer}
          locked={lockedReason !== null || isPending}
          lockedReasonId={lockedReason ? reasonId : undefined}
          onEdit={onEdit}
          pendingLabelId={pendingLabel ? pendingLabelId : undefined}
          today={today}
        />
        {isAnonymized ? null : (
          <CustomerMenu
            customer={customer}
            lifecycleLocked={isOffline || lockedReason !== null}
            onArchive={onArchive}
            onAskAnonymize={handleAsk}
            onRestore={onRestore}
            onViewPurchases={onViewPurchases}
            pending={isPending}
          />
        )}
      </div>
      <CustomerRowNotes
        isAnonymized={isAnonymized}
        lockedReason={lockedReason}
        pendingLabel={pendingLabel}
        pendingLabelId={pendingLabelId}
        reasonId={reasonId}
        shownState={shownState}
        unconfirmedCreation={Boolean(syncState)}
      />
      {confirming ? (
        <AnonymizeConfirm
          customer={customer}
          disabled={isPending}
          onCancel={handleCancel}
          onConfirm={handleConfirm}
        />
      ) : null}
    </ListBlock.Row>
  );
}

interface CustomerListProps extends RowActions {
  /** "5 clientes" or "2 de 5 clientes": the support text beside the title; empty while the list loads or finds nothing. */
  count: string;
  /** The customers that match the search. */
  customers: CustomerReadModel[];
  isLoading: boolean;
  /** Working from this device's collections while the connection is down. */
  isOffline: boolean;
  /** Opens the form of a new customer from a search that found nothing; offered on the active ones only. */
  onCreateFromSearch?:
    | ((event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
  pendingAction: string | null;
  /** The typed search; empty when none. */
  query: string;
  status: CustomerListStatus;
  /** Customers created on this device that the server has not confirmed yet. */
  syncStates: ReadonlyMap<string, PendingCustomer>;
  /** The store's today, in its own time zone. */
  today: string;
  /** How many customers the status has, before the search. */
  total: number;
  /** Edits made on this device that the server has not confirmed yet. */
  updateStates: ReadonlyMap<string, PendingCustomerUpdate>;
}

const LIST_TITLES: Record<CustomerListStatus, string> = {
  active: "Clientes cadastrados",
  archived: "Clientes arquivados",
};

export function CustomerList({
  count,
  customers,
  isLoading,
  isOffline,
  onCreateFromSearch,
  pendingAction,
  query,
  status,
  syncStates,
  today,
  total,
  updateStates,
  ...actions
}: CustomerListProps) {
  const listTitle = LIST_TITLES[status];
  if (isLoading) {
    return (
      <ListBlock
        className={REGISTRY_LIST_WIDTH}
        count=""
        skeleton={<RowSkeleton />}
        state="loading"
        title={listTitle}
      />
    );
  }
  if (total === 0) {
    if (status !== "active") {
      return (
        <EmptyState
          afterRead
          icon={UsersIcon}
          title="Nenhum cliente arquivado."
        />
      );
    }
    return (
      <EmptyState afterRead icon={UsersIcon} title="Nenhum cliente ainda." />
    );
  }
  if (customers.length === 0) {
    return (
      <ListBlock
        className={REGISTRY_LIST_WIDTH}
        count={count}
        emptyNotice={
          <>
            <ListNoResult>Nenhum cliente com “{query.trim()}”.</ListNoResult>
            {status === "active" && onCreateFromSearch ? (
              <Button
                disabled={pendingAction !== null}
                onClick={onCreateFromSearch}
                type="button"
                variant="outline"
              >
                Cadastrar cliente
              </Button>
            ) : null}
          </>
        }
        state="filtered-empty"
        title={listTitle}
      />
    );
  }
  return (
    <ListBlock
      className={REGISTRY_LIST_WIDTH}
      count={count}
      state="rows"
      title={listTitle}
    >
      {customers.map((customer) => (
        <CustomerRow
          {...actions}
          customer={customer}
          isOffline={isOffline}
          isPending={pendingAction !== null}
          key={customer.id}
          pendingAction={pendingAction}
          syncState={syncStates.get(customer.id)}
          today={today}
          updateState={updateStates.get(customer.id)}
        />
      ))}
    </ListBlock>
  );
}
