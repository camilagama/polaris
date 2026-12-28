import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
} from "@polaris/contracts";
import { isUuid } from "@polaris/domain/ids/uuid";
import { formatCustomerPhone } from "../customers/customers-model";
import { formatInstant } from "../lib/format";
import { NOTHING_CHANGED_TEXT } from "../lib/nothing-changed-text";
import {
  ACCESS_DENIED_TEXT,
  isServerFailureCode,
  legalAcceptanceMessage,
  rpcErrorCode,
  rpcErrorReason,
} from "../lib/rpc-error";
import { SAVING_TEXT } from "../lib/save-text";
import {
  type Loadable,
  loadErrorMessage,
  SALE_NOT_FOUND_TEXT,
} from "./sale-form-model";

export type LinkAction = SaleCustomerLinkReadModel["history"][number]["action"];

export interface SaleCustomerLinkChange {
  changed: boolean;
  link: SaleCustomerLinkReadModel;
}

export const VALUES_UNCHANGED_NOTE =
  "Associar um cliente não altera os valores da venda: itens, preços, ajustes, pagamento e estoque continuam como foram confirmados.";

/** The reason an action of the sale is off while the tab does not reach the server. */
export const OFFLINE_REASON = "Precisa de conexão";

export const actionButtonLabels: Readonly<Record<LinkAction, string>> = {
  assign: "Associar cliente",
  reassign: "Trocar cliente",
  unassign: "Remover cliente",
};

const historyActionLabels: Readonly<Record<LinkAction, string>> = {
  assign: "Cliente associado",
  reassign: "Cliente trocado",
  unassign: "Cliente removido",
};

const successMessages: Readonly<Record<LinkAction, string>> = {
  assign: "Cliente associado à venda.",
  reassign: "Cliente trocado.",
  unassign: "Cliente removido da venda.",
};

/** The page opened without `?saleId=`: the sale is chosen in the history (there is no form for an identifier). */
export const SALE_ID_MISSING_MESSAGE =
  "Escolha a venda no histórico para ver o detalhe e o cliente dela.";

/** The page opened with a `?saleId=` that is not a UUID. */
export const INVALID_SALE_ID_MESSAGE =
  "Este endereço não aponta para uma venda. Escolha a venda no histórico.";

/* -------------------------------------------------------------------------- */
/* Sale identifier (in the URL)                                               */
/* -------------------------------------------------------------------------- */

/** Returns the lowercase sale ID, or null when the text is not a UUID. */
export function parseSaleId(text: string | null): string | null {
  const trimmed = (text ?? "").trim();
  return isUuid(trimmed) ? trimmed.toLowerCase() : null;
}

export type SaleIdParam =
  | { kind: "absent" }
  | { kind: "invalid" }
  | { kind: "valid"; saleId: string };

/** Reads `?saleId=<uuid>` from a query string; the ID is never customer data. */
export function readSaleIdParam(search: string): SaleIdParam {
  const raw = new URLSearchParams(search).get("saleId");
  if (raw === null) {
    return { kind: "absent" };
  }
  const saleId = parseSaleId(raw);
  return saleId === null ? { kind: "invalid" } : { kind: "valid", saleId };
}

/* -------------------------------------------------------------------------- */
/* Request ordering                                                           */
/* -------------------------------------------------------------------------- */

/** A counter kept in a ref: only the latest request of a load may apply. */
export interface RequestSequence {
  current: number;
}

/** Starts a request and invalidates every earlier one. */
export function nextRequestToken(sequence: RequestSequence): number {
  sequence.current += 1;
  return sequence.current;
}

export function isLatestRequest(
  sequence: RequestSequence,
  token: number
): boolean {
  return sequence.current === token;
}

/* -------------------------------------------------------------------------- */
/* State                                                                      */
/* -------------------------------------------------------------------------- */

export interface LinkFailure {
  message: string;
  reason: string | null;
  /** The customer choices are stale: reload them and choose again. */
  reloadCustomers: boolean;
  /** The sale's attribution changed or is unknown: reload it before retrying. */
  reloadLink: boolean;
}

type LinkSubmission =
  | { phase: "idle" }
  | { action: LinkAction; phase: "submitting" }
  | { failure: LinkFailure; phase: "error" }
  | { changed: boolean; message: string; phase: "success" };

/** The sale's current customer, read alone by ID: it names the customer without reading the whole list. */
type CurrentCustomerLoad =
  | { status: "idle" }
  | { customerId: string; status: "loading" }
  | { customerId: string; message: string; status: "error" }
  | { customerId: string; status: "ready"; value: CustomerReadModel };

export interface LinkPanelState {
  currentCustomer: CurrentCustomerLoad;
  /** The whole list is read only once the choice of customer opens: until then it is idle. */
  customers: Loadable<readonly CustomerReadModel[]> | { status: "idle" };
  link: Loadable<SaleCustomerLinkReadModel>;
  selectedCustomerId: string;
  submission: LinkSubmission;
}

export function initialLinkPanelState(): LinkPanelState {
  return {
    currentCustomer: { status: "idle" },
    customers: { status: "idle" },
    link: { status: "loading" },
    selectedCustomerId: "",
    submission: { phase: "idle" },
  };
}

function activeCustomers(state: LinkPanelState): readonly CustomerReadModel[] {
  return state.customers.status === "ready"
    ? state.customers.value.filter((customer) => customer.status === "active")
    : [];
}

function isSelectedActive(state: LinkPanelState): boolean {
  return activeCustomers(state).some(
    (customer) => customer.id === state.selectedCustomerId
  );
}

export function isLinkSubmitting(state: LinkPanelState): boolean {
  return state.submission.phase === "submitting";
}

/* ---- loading -------------------------------------------------------------- */

/** Starts a (re)load; an already loaded link stays visible while it refreshes. */
export function linkLoading(state: LinkPanelState): LinkPanelState {
  return state.link.status === "ready"
    ? state
    : { ...state, link: { status: "loading" } };
}

export function customersLoading(state: LinkPanelState): LinkPanelState {
  return state.customers.status === "ready"
    ? state
    : { ...state, customers: { status: "loading" } };
}

/** The ID of the customer the sale has now, once the link is loaded. */
export function currentCustomerId(state: LinkPanelState): string | null {
  return state.link.status === "ready"
    ? state.link.value.current.customerId
    : null;
}

/** Starts the read of the customer's name; a name already loaded for the same customer stays while it refreshes. */
export function currentCustomerLoading(
  state: LinkPanelState,
  customerId: string
): LinkPanelState {
  const { currentCustomer } = state;
  return currentCustomer.status === "ready" &&
    currentCustomer.customerId === customerId
    ? state
    : { ...state, currentCustomer: { customerId, status: "loading" } };
}

export function currentCustomerLoaded(
  state: LinkPanelState,
  customer: CustomerReadModel
): LinkPanelState {
  return {
    ...state,
    currentCustomer: {
      customerId: customer.id,
      status: "ready",
      value: customer,
    },
  };
}

export function currentCustomerLoadFailed(
  state: LinkPanelState,
  customerId: string,
  error: unknown
): LinkPanelState {
  const { currentCustomer } = state;
  if (
    currentCustomer.status === "ready" &&
    currentCustomer.customerId === customerId
  ) {
    return state;
  }
  return {
    ...state,
    currentCustomer: {
      customerId,
      message: loadErrorMessage(error, "o cliente da venda"),
      status: "error",
    },
  };
}

/**
 * Keeps the choice only while it can still be chosen: it must not be the sale's
 * current customer (the picker leaves that one out) and, once customers are
 * loaded, it must still be an active customer.
 */
function settleSelection(state: LinkPanelState): LinkPanelState {
  if (state.selectedCustomerId === "") {
    return state;
  }
  const currentId =
    state.link.status === "ready" ? state.link.value.current.customerId : null;
  const choosable =
    state.selectedCustomerId !== currentId &&
    (state.customers.status !== "ready" || isSelectedActive(state));
  return choosable ? state : { ...state, selectedCustomerId: "" };
}

export function linkLoaded(
  state: LinkPanelState,
  link: SaleCustomerLinkReadModel
): LinkPanelState {
  return settleSelection({ ...state, link: { status: "ready", value: link } });
}

export function linkLoadFailed(
  state: LinkPanelState,
  error: unknown
): LinkPanelState {
  const message =
    rpcErrorReason(error) === "sale_not_found"
      ? SALE_NOT_FOUND_TEXT
      : loadErrorMessage(error, "o cliente da venda");
  return { ...state, link: { message, status: "error" } };
}

/** A new customer list drops a selection that is no longer an active customer. */
export function customersLoaded(
  state: LinkPanelState,
  customers: readonly CustomerReadModel[]
): LinkPanelState {
  const next: LinkPanelState = {
    ...state,
    customers: { status: "ready", value: customers },
  };
  return settleSelection(next);
}

export function customersLoadFailed(
  state: LinkPanelState,
  error: unknown
): LinkPanelState {
  return {
    ...state,
    customers: {
      message: loadErrorMessage(error, "os clientes"),
      status: "error",
    },
    selectedCustomerId: "",
  };
}

export function selectCustomer(
  state: LinkPanelState,
  customerId: string
): LinkPanelState {
  return { ...state, selectedCustomerId: customerId };
}

export function customerPicked(
  state: LinkPanelState,
  customer: CustomerReadModel
): LinkPanelState {
  const customers: LinkPanelState["customers"] =
    state.customers.status === "ready"
      ? {
          status: "ready",
          value: [
            ...state.customers.value.filter(
              (other) => other.id !== customer.id
            ),
            customer,
          ],
        }
      : state.customers;
  return settleSelection({
    ...state,
    customers,
    selectedCustomerId: customer.id,
  });
}

/* -------------------------------------------------------------------------- */
/* Allowed actions and commands                                               */
/* -------------------------------------------------------------------------- */

export interface ActionState {
  action: LinkAction;
  enabled: boolean;
  /** Why the action is disabled, when it is. */
  hint: string | null;
  label: string;
}

/** Why nothing can be sent while no customer is picked. */
export const CHOOSE_CUSTOMER_HINT = "Escolha um cliente ativo.";

function chooseHint(state: LinkPanelState): string | null {
  const current =
    state.link.status === "ready" ? state.link.value.current.customerId : null;
  if (!isSelectedActive(state)) {
    return CHOOSE_CUSTOMER_HINT;
  }
  if (current !== null && current === state.selectedCustomerId) {
    return "Escolha um cliente diferente do atual.";
  }
  return null;
}

/**
 * The actions the current attribution allows: assign when the sale has no
 * customer; reassign and unassign when it has one. Each says whether it can be
 * used right now.
 */
export function availableActions(state: LinkPanelState): ActionState[] {
  if (state.link.status !== "ready") {
    return [];
  }
  const busy = isLinkSubmitting(state);
  const hint = chooseHint(state);
  const submitting =
    state.submission.phase === "submitting" ? state.submission.action : null;
  const label = (action: LinkAction) =>
    submitting === action ? SAVING_TEXT : actionButtonLabels[action];
  if (state.link.value.current.customerId === null) {
    return [
      {
        action: "assign",
        enabled: !busy && hint === null,
        hint,
        label: label("assign"),
      },
    ];
  }
  return [
    {
      action: "reassign",
      enabled: !busy && hint === null,
      hint,
      label: label("reassign"),
    },
    {
      action: "unassign",
      enabled: !busy,
      hint: null,
      label: label("unassign"),
    },
  ];
}

interface CommandTarget {
  expectedVersion: number;
  organizationId: string;
  saleId: string;
}

export type LinkCommand =
  | {
      action: "assign" | "reassign";
      input: CommandTarget & { customerId: string };
    }
  | { action: "unassign"; input: CommandTarget };

export type LinkCommandResult =
  | { command: LinkCommand; ok: true }
  | { message: string; ok: false };

/**
 * Builds the request for an allowed, enabled action. Every request carries the
 * `expectedVersion` the operator saw.
 */
export function buildLinkCommand(
  state: LinkPanelState,
  action: LinkAction,
  context: { organizationId: string; saleId: string }
): LinkCommandResult {
  if (state.link.status !== "ready") {
    return { message: "Aguarde o carregamento da venda.", ok: false };
  }
  const allowed = availableActions(state).find(
    (candidate) => candidate.action === action
  );
  if (!allowed) {
    return {
      message: "Esta ação não está disponível para o estado atual da venda.",
      ok: false,
    };
  }
  if (!allowed.enabled) {
    return {
      message: allowed.hint ?? "Aguarde a alteração em andamento.",
      ok: false,
    };
  }
  const target: CommandTarget = {
    expectedVersion: state.link.value.current.version,
    organizationId: context.organizationId,
    saleId: context.saleId,
  };
  if (action === "unassign") {
    return { command: { action, input: target }, ok: true };
  }
  return {
    command: {
      action,
      input: { ...target, customerId: state.selectedCustomerId },
    },
    ok: true,
  };
}

/* -------------------------------------------------------------------------- */
/* Submission                                                                 */
/* -------------------------------------------------------------------------- */

/** Marks the request in flight; a second start while submitting is ignored. */
export function beginLinkSubmission(
  state: LinkPanelState,
  action: LinkAction
): LinkPanelState {
  return isLinkSubmitting(state)
    ? state
    : { ...state, submission: { action, phase: "submitting" } };
}

/** A command rejected before any request (not enabled or not ready). */
export function rejectLinkCommand(
  state: LinkPanelState,
  message: string
): LinkPanelState {
  return {
    ...state,
    submission: {
      failure: {
        message,
        reason: null,
        reloadCustomers: false,
        reloadLink: false,
      },
      phase: "error",
    },
  };
}

export function linkSubmitted(
  state: LinkPanelState,
  action: LinkAction,
  change: SaleCustomerLinkChange
): LinkPanelState {
  return {
    ...state,
    link: { status: "ready", value: change.link },
    selectedCustomerId: "",
    submission: {
      changed: change.changed,
      message: change.changed ? successMessages[action] : NOTHING_CHANGED_TEXT,
      phase: "success",
    },
  };
}

export function linkSubmitFailed(
  state: LinkPanelState,
  error: unknown
): LinkPanelState {
  return linkSubmitRefused(state, mapLinkError(error));
}

export function linkSubmitRefused(
  state: LinkPanelState,
  failure: LinkFailure
): LinkPanelState {
  return { ...state, submission: { failure, phase: "error" } };
}

/** The refusals that say the screen was read again; the text is picked once the reads are over. */
const RELOADED_VERSION_CONFLICT =
  "Outra pessoa alterou o cliente desta venda. Recarregamos o estado atual; nada foi alterado agora. Revise e tente novamente.";
const RELOADED_STATE_CONFLICT =
  "Essa ação não serve para o estado atual da venda (por exemplo, ela já tem cliente). Recarregamos o estado atual; nada foi alterado.";
const LINK_REQUEST_REFUSED =
  "O Polaris recusou os dados do pedido. Revise e tente novamente.";
const LINK_SALE_OR_CUSTOMER_NOT_FOUND =
  "A venda ou o cliente não foi encontrado nesta loja. Escolha outro cliente ou abra a venda pelo Histórico.";
const RELOADED_ARCHIVED =
  "O cliente escolhido foi arquivado e não pode receber vendas. Atualizamos a lista; escolha outro cliente.";
const RELOADED_CUSTOMER_GONE =
  "O cliente escolhido não existe mais nesta loja. Atualizamos a lista; escolha outro cliente.";
const RELOADED_CONFLICT =
  "O estado da venda ou do cliente mudou. Recarregamos os dados; revise e tente novamente.";
const RELOADED_UNKNOWN =
  "Não foi possível concluir agora. Recarregamos o estado da venda para você conferir antes de tentar novamente.";

const UNREAD_TEXTS: ReadonlyMap<string, string> = new Map([
  [
    RELOADED_VERSION_CONFLICT,
    "Outra pessoa alterou o cliente desta venda. Nada foi alterado agora. Revise e tente novamente.",
  ],
  [
    RELOADED_STATE_CONFLICT,
    "Essa ação não serve para o estado atual da venda (por exemplo, ela já tem cliente). Nada foi alterado.",
  ],
  [
    RELOADED_ARCHIVED,
    "O cliente escolhido foi arquivado e não pode receber vendas. Escolha outro cliente.",
  ],
  [
    RELOADED_CUSTOMER_GONE,
    "O cliente escolhido não existe mais nesta loja. Escolha outro cliente.",
  ],
  [
    RELOADED_CONFLICT,
    "O estado da venda ou do cliente mudou. Revise e tente novamente.",
  ],
  [
    RELOADED_UNKNOWN,
    "Não foi possível concluir agora. Confira o estado da venda antes de tentar novamente.",
  ],
]);

/**
 * The failure to show once the reads it asked for are over: when one of them failed, the text that says the screen was
 * read again would be false, so the shorter sentence of the same refusal takes its place.
 */
export function failureAfterReads(
  failure: LinkFailure,
  readsSucceeded: boolean
): LinkFailure {
  const unread = readsSucceeded ? undefined : UNREAD_TEXTS.get(failure.message);
  return unread === undefined ? failure : { ...failure, message: unread };
}

const reasonFailures = new Map<string, Omit<LinkFailure, "reason">>([
  [
    "sale_customer_link_version_conflict",
    {
      message: RELOADED_VERSION_CONFLICT,
      reloadCustomers: false,
      reloadLink: true,
    },
  ],
  [
    "sale_customer_link_state_conflict",
    {
      message: RELOADED_STATE_CONFLICT,
      reloadCustomers: false,
      reloadLink: true,
    },
  ],
  [
    "sale_customer_archived",
    {
      message: RELOADED_ARCHIVED,
      reloadCustomers: true,
      reloadLink: false,
    },
  ],
  [
    "customer_not_found",
    {
      message: RELOADED_CUSTOMER_GONE,
      reloadCustomers: true,
      reloadLink: false,
    },
  ],
  [
    "sale_not_found",
    {
      message: SALE_NOT_FOUND_TEXT,
      reloadCustomers: false,
      reloadLink: false,
    },
  ],
  [
    "invalid_sale_customer_link",
    {
      message: LINK_REQUEST_REFUSED,
      reloadCustomers: false,
      reloadLink: false,
    },
  ],
]);

function codeFailure(code: string | undefined): Omit<LinkFailure, "reason"> {
  const plain = {
    message: "",
    reloadCustomers: false,
    reloadLink: false,
  };
  switch (code) {
    case "UNAUTHORIZED":
      return {
        ...plain,
        message: "O vínculo do cliente com a venda não foi alterado.",
      };
    case "FORBIDDEN":
      return {
        ...plain,
        message: ACCESS_DENIED_TEXT,
      };
    case "BAD_REQUEST":
      return {
        ...plain,
        message: LINK_REQUEST_REFUSED,
      };
    case "NOT_FOUND":
      return {
        ...plain,
        message: LINK_SALE_OR_CUSTOMER_NOT_FOUND,
        reloadCustomers: true,
        reloadLink: true,
      };
    case "CONFLICT":
      return {
        ...plain,
        message: RELOADED_CONFLICT,
        reloadCustomers: true,
        reloadLink: true,
      };
    default:
      return {
        ...plain,
        message: RELOADED_UNKNOWN,
        reloadLink: true,
      };
  }
}

/**
 * Maps an oRPC error to a message and to what to reload. A known `data.reason`
 * on a 400/404/409 refines the generic per-code message. Network, 5xx and
 * unknown errors reload the link: repeating an action that already took effect
 * is a harmless version conflict, never a duplicate.
 */
export function mapLinkError(error: unknown): LinkFailure {
  const unaccepted = legalAcceptanceMessage(error);
  if (unaccepted !== undefined) {
    return {
      message: unaccepted,
      reason: null,
      reloadCustomers: false,
      reloadLink: false,
    };
  }
  const code = rpcErrorCode(error);
  const reason = rpcErrorReason(error) ?? null;
  const refinable =
    code === "BAD_REQUEST" || code === "NOT_FOUND" || code === "CONFLICT";
  const refined =
    refinable && reason !== null ? reasonFailures.get(reason) : undefined;
  if (refined) {
    return { ...refined, reason };
  }
  const base = isServerFailureCode(code)
    ? codeFailure(undefined)
    : codeFailure(code);
  return { ...base, reason: refinable ? reason : null };
}

/* -------------------------------------------------------------------------- */
/* Views                                                                      */
/* -------------------------------------------------------------------------- */

function customerLabel(customer: CustomerReadModel): string {
  return customer.status === "archived"
    ? `${customer.name} (arquivado)`
    : customer.name;
}

/** A customer whose data is in hand: from the list once it was read, else the one read alone for the current customer. */
function knownCustomer(
  state: LinkPanelState,
  customerId: string
): CustomerReadModel | undefined {
  const fromList =
    state.customers.status === "ready"
      ? state.customers.value.find((candidate) => candidate.id === customerId)
      : undefined;
  if (fromList) {
    return fromList;
  }
  const { currentCustomer } = state;
  return currentCustomer.status === "ready" &&
    currentCustomer.customerId === customerId
    ? currentCustomer.value
    : undefined;
}

interface HistorySubject {
  entry: SaleCustomerLinkReadModel["history"][number];
  subjectId: string | null;
}

/** The customer a history entry is about: the one it set, or, for a removal, the one the sale had before it. */
function historySubjects(link: SaleCustomerLinkReadModel): HistorySubject[] {
  const entries = [...link.history].sort(
    (left, right) => left.version - right.version
  );
  const subjects: HistorySubject[] = [];
  let previousCustomerId: string | null = null;
  for (const entry of entries) {
    subjects.push({
      entry,
      subjectId:
        entry.action === "unassign" ? previousCustomerId : entry.customerId,
    });
    previousCustomerId = entry.customerId;
  }
  return subjects;
}

/**
 * Whether the history names a customer that is not the current one: only then the list is read when the sale opens,
 * to name it. A sale with no customer and no history, or with one customer never changed, reads no list.
 */
export function historyNeedsCustomerList(state: LinkPanelState): boolean {
  if (state.link.status !== "ready") {
    return false;
  }
  const currentId = state.link.value.current.customerId;
  return historySubjects(state.link.value).some(
    ({ subjectId }) => subjectId !== null && subjectId !== currentId
  );
}

const LOADING_CUSTOMER_LABEL = "Carregando cliente…";
const UNAVAILABLE_CUSTOMER_LABEL = "Cliente indisponível";

/** What a history row says about a customer: its name, or why there is none yet. */
function historyCustomerText(
  state: LinkPanelState,
  customerId: string
): string {
  const known = knownCustomer(state, customerId);
  if (known) {
    return customerLabel(known);
  }
  if (customerId === currentCustomerId(state)) {
    return state.currentCustomer.status === "error"
      ? UNAVAILABLE_CUSTOMER_LABEL
      : LOADING_CUSTOMER_LABEL;
  }
  return state.customers.status === "ready" ||
    state.customers.status === "error"
    ? UNAVAILABLE_CUSTOMER_LABEL
    : LOADING_CUSTOMER_LABEL;
}

export interface CurrentCustomerView {
  detail: string | null;
  kind: "customer" | "customer-error" | "error" | "loading" | "none";
  label: string;
}

/** The customer the sale currently has, by name only. */
export function currentCustomerView(
  state: LinkPanelState
): CurrentCustomerView {
  if (state.link.status === "loading") {
    return { detail: null, kind: "loading", label: "Carregando…" };
  }
  if (state.link.status === "error") {
    return { detail: null, kind: "error", label: state.link.message };
  }
  const { current } = state.link.value;
  if (current.customerId === null) {
    return {
      detail:
        current.version === 0
          ? "Esta venda nunca teve cliente associado."
          : "O cliente foi removido desta venda.",
      kind: "none",
      label: "Sem cliente",
    };
  }
  const detail = `Versão ${current.version} da atribuição.`;
  const known = knownCustomer(state, current.customerId);
  if (known) {
    return { detail, kind: "customer", label: customerLabel(known) };
  }
  const { currentCustomer } = state;
  if (
    currentCustomer.status === "error" &&
    currentCustomer.customerId === current.customerId
  ) {
    return { detail, kind: "customer-error", label: currentCustomer.message };
  }
  return { detail, kind: "loading", label: LOADING_CUSTOMER_LABEL };
}

/** A customer that can be picked, with what the search of the picker reads. */
export type CustomerOption = Pick<
  CustomerReadModel,
  "email" | "id" | "name" | "phone"
>;

/** The second line of an option, which usually tells homonyms apart: the phone, or the e-mail when there is none. */
export function customerContact({ email, phone }: CustomerOption): string {
  return phone ? formatCustomerPhone(phone) : (email ?? "");
}

export type PickerView =
  | { kind: "loading"; message: string }
  | { kind: "error"; message: string }
  | { href: string; kind: "empty"; message: string }
  | { kind: "ready"; options: CustomerOption[] };

/** Only active customers can be newly linked; the current one is left out. */
export function pickerView(state: LinkPanelState): PickerView {
  // the sale just confirmed opens the choice before its link is read, and there is nothing to choose for until then
  if (state.link.status === "error") {
    return { kind: "error", message: state.link.message };
  }
  if (
    state.link.status === "loading" ||
    state.customers.status === "loading" ||
    state.customers.status === "idle"
  ) {
    return { kind: "loading", message: "Carregando clientes…" };
  }
  if (state.customers.status === "error") {
    return { kind: "error", message: state.customers.message };
  }
  const currentId =
    state.link.status === "ready" ? state.link.value.current.customerId : null;
  const active = activeCustomers(state);
  const options = active
    .filter((customer) => customer.id !== currentId)
    .map(({ email, id, name, phone }) => ({ email, id, name, phone }))
    .sort((left, right) => left.name.localeCompare(right.name, "pt-BR"));
  if (options.length === 0) {
    return {
      href: "/customers",
      kind: "empty",
      message:
        active.length === 0
          ? "Você ainda não tem cliente ativo."
          : "Nenhum outro cliente ativo para escolher.",
    };
  }
  return { kind: "ready", options };
}

export interface HistoryRow {
  actionLabel: string;
  dateText: string;
  key: string;
  text: string;
  version: number;
}

/** The version history, newest first, with customer names resolved. */
export function historyRows(state: LinkPanelState): HistoryRow[] {
  if (state.link.status !== "ready") {
    return [];
  }
  const rows: HistoryRow[] = historySubjects(state.link.value).map(
    ({ entry, subjectId }) => {
      const actionLabel = historyActionLabels[entry.action];
      return {
        actionLabel,
        dateText: formatInstant(entry.createdAt),
        key: `v${entry.version}`,
        text:
          subjectId === null
            ? actionLabel
            : `${actionLabel}: ${historyCustomerText(state, subjectId)}`,
        version: entry.version,
      };
    }
  );
  return rows.reverse();
}

export interface SubmissionView {
  kind: "error" | "idle" | "submitting" | "success";
  message: string | null;
}

export function submissionView(state: LinkPanelState): SubmissionView {
  const { submission } = state;
  switch (submission.phase) {
    case "submitting":
      return { kind: "submitting", message: SAVING_TEXT };
    case "error":
      return { kind: "error", message: submission.failure.message };
    case "success":
      return { kind: "success", message: submission.message };
    default:
      return { kind: "idle", message: null };
  }
}
