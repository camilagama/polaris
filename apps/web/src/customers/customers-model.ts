import type { CustomerReadModel } from "@polaris/contracts";
import {
  MAX_CUSTOMER_EMAIL_LENGTH,
  MAX_CUSTOMER_NAME_LENGTH,
  MAX_CUSTOMER_PHONE_LENGTH,
} from "@polaris/domain/customers/customer";
import { searchKey } from "../catalog/product-search-model";
import { SERVER_EMAIL_PATTERN } from "../lib/email-pattern";
import { searchWords } from "../lib/fold-text";
import { NOTHING_CHANGED_TEXT } from "../lib/nothing-changed-text";
import { personInitials } from "../lib/person-initials";
import {
  ACCESS_DENIED_TEXT,
  CHANGE_OUTCOME_UNKNOWN,
  commonFailureMessage,
  isConnectionFailure,
  legalAcceptanceMessage,
  rpcErrorCode,
  readErrorMessage,
} from "../lib/rpc-error";
import {
  PENDING_SEND_TEXT,
  REJECTED_ON_SEND_TEXT,
  SENDING_TEXT,
} from "../lib/send-state-text";
import type { PendingCustomer } from "../offline/customer-create";
import type { PendingCustomerUpdate } from "../offline/customer-update";
import { isOutboxFull, OUTBOX_FULL_TEXT } from "../offline/outbox/outbox-full";
import { EMAIL_INVALID } from "../sign-in/password-texts";
import { type CustomerDraft, emptyCustomerDraft } from "./customer-draft";

export type CustomerListStatus = "active" | "archived";
export type CustomerAction = "anonymize" | "archive" | "restore";
export type CustomerFailure =
  | CustomerAction
  | "duplicate-check"
  | "load"
  | "save";

export const STATUS_OPTIONS: ReadonlyArray<
  readonly [CustomerListStatus, string]
> = [
  ["active", "Ativos"],
  ["archived", "Arquivados"],
];

export const CONTACT_REQUIRED_TEXT =
  "Informe ao menos um telefone ou e-mail para o cliente.";
export const NAME_REQUIRED_TEXT = "Informe o nome do cliente.";
export const CUSTOMER_EMAIL_INVALID_TEXT = EMAIL_INVALID;

/** What stops the save before the server: which field is marked ("both" when the whole contact is missing) and the sentence. */
export interface ContactError {
  field: "both" | "email";
  text: string;
}

const NOTICE_NAME_LIMIT = 30;

/**
 * "Cliente “Ana Lima”" for the notice of a new customer, or just "Cliente" when the name is longer than 30 letters: a
 * long name would break the notice into three lines and push the news below its own "Cadastrar outro".
 */
export function newCustomerSubject(name: string): string {
  return Array.from(name).length > NOTICE_NAME_LIMIT
    ? "Cliente"
    : `Cliente “${name}”`;
}

/** What a saved edit says: the name the server answered with, or the one fixed phrase when it changed nothing. */
export function editedCustomerNotice(changed: boolean, name: string): string {
  return changed ? `Cliente “${name}” atualizado.` : NOTHING_CHANGED_TEXT;
}

const MOBILE_OR_LANDLINE = /^(\d\d)(\d{4,5})(\d{4})$/;

/**
 * The phone as the list shows it: 11 digits as "(11) 90000-0003", 10 as "(11) 3000-0003". Any other size, or
 * anything with more than digits (typed with its own marks), stays as it was typed.
 */
export function formatCustomerPhone(phone: string): string {
  return phone.replace(MOBILE_OR_LANDLINE, "($1) $2-$3");
}

const NOT_DIGIT = /\D/g;
const PHONE_TYPED = /^[\d\s().+-]+$/;
/** "55" before a DDD and 8 or 9 digits: a phone pasted with the country code, kept here without it. */
const BRAZIL_PREFIXED = /^55(\d{10,11})$/;

const TYPED_COUNTRY_CODE = /^\+55/;

/**
 * A typed "+55" is the country code whatever follows it, so a partial "+55 11" looks for "11". Without the "+", 55 is
 * a real area code (RS) and only a full phone of 12 or 13 digits loses it.
 */
function withoutCountryCode(typed: string): string {
  const digits = typed.replace(NOT_DIGIT, "");
  if (TYPED_COUNTRY_CODE.test(typed.trim())) {
    return digits.slice(2);
  }
  return BRAZIL_PREFIXED.exec(digits)?.[1] ?? digits;
}

/**
 * The customers whose name has every typed word, in any order, or whose phone or e-mail has the typed text (an empty
 * text keeps them all), in the order they came. The name and the e-mail ignore accents and case; a query made of
 * digits and phone marks compares digits only, so "(11) 9000", "119000" and "11 9000" find the same customer.
 */
export function filterCustomers<
  T extends Pick<CustomerReadModel, "email" | "name" | "phone">,
>(customers: readonly T[], query: string): T[] {
  const key = searchKey(query);
  if (key === "") {
    return [...customers];
  }
  // only a query typed as a phone compares digits: "Loja 2" is a name, not the phone digit 2
  const digits = PHONE_TYPED.test(query.trim())
    ? withoutCountryCode(query)
    : "";
  const words = searchWords(key);
  return customers.filter((customer) => {
    const name = searchKey(customer.name);
    return (
      words.every((word) => name.includes(word)) ||
      (customer.email !== null && searchKey(customer.email).includes(key)) ||
      (digits !== "" &&
        customer.phone !== null &&
        customer.phone.replace(NOT_DIGIT, "").includes(digits))
    );
  });
}

const HAS_DIGIT = /\d/;

/** A new customer's form started from what was searched: the text goes to the field it reads like. */
export function customerDraftFromSearch(typed: string): CustomerDraft {
  const text = typed.trim();
  if (text.includes("@")) {
    return {
      ...emptyCustomerDraft,
      email: text.slice(0, MAX_CUSTOMER_EMAIL_LENGTH),
    };
  }
  if (PHONE_TYPED.test(text) && HAS_DIGIT.test(text)) {
    return {
      ...emptyCustomerDraft,
      phone: text.slice(0, MAX_CUSTOMER_PHONE_LENGTH),
    };
  }
  return {
    ...emptyCustomerDraft,
    name: text.slice(0, MAX_CUSTOMER_NAME_LENGTH),
  };
}

/** A typed e-mail must be one the server accepts; an empty one is fine (the phone may be the contact). */
export function hasMalformedCustomerEmail(draft: CustomerDraft): boolean {
  const email = draft.email.trim();
  return email !== "" && !SERVER_EMAIL_PATTERN.test(email);
}

export function hasCustomerContact(draft: CustomerDraft): boolean {
  return Boolean(draft.phone.trim() || draft.email.trim());
}

/** What did not happen, without the sentence about the session: the notice of the shell carries that one. */
function unauthorizedText(action?: CustomerFailure): string {
  switch (action) {
    case "anonymize":
      return "O cliente não foi anonimizado.";
    case "archive":
      return "O cliente não foi arquivado.";
    case "restore":
      return "O cliente não foi restaurado.";
    case "load":
      return "Não foi possível carregar os clientes.";
    case "duplicate-check":
      return "Não foi possível conferir se o cliente já existe.";
    default:
      return "O cliente não foi salvo.";
  }
}

const DUPLICATE_CHECK_FAILED =
  "Não foi possível verificar possíveis clientes repetidos. Tente novamente antes de salvar.";

function isWrite(action?: CustomerFailure): boolean {
  return action !== "load" && action !== "duplicate-check";
}

const CONFLICT_UNREAD_TEXT =
  "Os dados do cliente mudaram em outro lugar. Atualize a lista e tente novamente.";

/** The refused version says the list was updated only when it was read again; otherwise it asks the person to update it. */
export function conflictMessage(
  error: unknown,
  action: CustomerFailure,
  read: boolean
): string {
  if (rpcErrorCode(error) === "CONFLICT" && !read) {
    return CONFLICT_UNREAD_TEXT;
  }
  return customerErrorMessage(error, action);
}

function deviceQueueMessage(error: unknown): string | undefined {
  if (isOutboxFull(error)) {
    return OUTBOX_FULL_TEXT;
  }
  if (
    error instanceof Error &&
    error.message === "customer_has_pending_command"
  ) {
    return "Este cliente já tem uma alteração ou um cadastro aguardando envio. Espere o envio ou resolva em Pendências.";
  }
  return undefined;
}

function writeDoubtMessage(error: unknown): string | undefined {
  return isConnectionFailure(error) ? CHANGE_OUTCOME_UNKNOWN : undefined;
}

export function customerErrorMessage(
  error: unknown,
  action?: CustomerFailure
): string {
  const onDevice = deviceQueueMessage(error);
  if (onDevice !== undefined) {
    return onDevice;
  }
  // the duplicate check is a read: a cut of it is no write that may have been saved
  const common =
    action === "duplicate-check"
      ? legalAcceptanceMessage(error)
      : commonFailureMessage(
          error,
          action === "load" ? "os clientes" : undefined,
          { directWrite: isWrite(action) }
        );
  if (common !== undefined) {
    return common;
  }
  // a write whose answer the connection cut may have been saved: never "revise os campos"
  const doubt = isWrite(action) ? writeDoubtMessage(error) : undefined;
  if (doubt !== undefined) {
    return doubt;
  }
  const code = rpcErrorCode(error);
  if (code === "UNAUTHORIZED") {
    return unauthorizedText(action);
  }
  if (code === "FORBIDDEN") {
    return ACCESS_DENIED_TEXT;
  }
  if (
    code === "BAD_REQUEST" &&
    (action === "save" || action === "duplicate-check")
  ) {
    return "Confira o nome e informe ao menos um telefone ou um e-mail completo.";
  }
  if (code === "CONFLICT") {
    // only an edit's save can be refused by a version, and its reread lands in the form, not only in the list
    return action === "save"
      ? "Os dados do cliente mudaram em outro lugar. O que você digitou foi mantido; confira e salve de novo."
      : "Os dados do cliente mudaram em outro lugar. A lista foi atualizada.";
  }
  if (code === "NOT_FOUND") {
    return "O cliente não existe mais nesta loja.";
  }
  if (action === "duplicate-check") {
    return DUPLICATE_CHECK_FAILED;
  }
  if (code === "SERVICE_UNAVAILABLE" && action === "load") {
    return "A lista de clientes está temporariamente indisponível. Tente novamente.";
  }
  if (action === "load") {
    return readErrorMessage(error, "os clientes");
  }
  return "Não foi possível salvar o cliente. Revise os campos e tente novamente.";
}

/** The circle of a customer: the initials the sales history draws ("Ana Lima" → "AL"); "?" when the name has no letter. */
export function customerInitials(name: string): string {
  return personInitials(name) || "?";
}

export function customerStatusLabel(customer: CustomerReadModel): string {
  if (customer.anonymizedAt !== null) {
    return "Anonimizado";
  }
  return customer.status === "active" ? "Ativo" : "Arquivado";
}

/**
 * Nothing can be done to a customer the server has not confirmed, nor on top of
 * an edit it has not confirmed (the next one would be made from a version the
 * server has not produced yet).
 */
export function lockedReasonFor(
  syncState: PendingCustomer | undefined,
  updateState: PendingCustomerUpdate | undefined
): string | null {
  if (syncState) {
    return "Disponível depois que o cadastro for enviado.";
  }
  if (updateState) {
    return updateState.state === "rejected"
      ? "A alteração foi recusada. Resolva em Pendências antes de alterar de novo."
      : "Disponível depois que a alteração for enviada.";
  }
  return null;
}

export function syncStateLabel(
  syncState: PendingCustomer | PendingCustomerUpdate,
  isUpdate: boolean
): string {
  if (syncState.state === "rejected") {
    return isUpdate ? "Alteração recusada no envio" : REJECTED_ON_SEND_TEXT;
  }
  if (syncState.state === "sending") {
    return isUpdate ? "Enviando alteração…" : SENDING_TEXT;
  }
  return isUpdate ? "Alteração aguardando envio" : PENDING_SEND_TEXT;
}
