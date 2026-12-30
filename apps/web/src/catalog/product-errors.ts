import {
  MAX_PRODUCT_DESCRIPTION_LENGTH,
  MAX_PRODUCT_NAME_LENGTH,
} from "@polaris/domain/catalog/product";
import { clockPartsInTimezone } from "../lib/dates";
import { formatQuantity } from "../lib/format";
import { MORE_DETAILS_TEXT } from "../lib/more-details-text";
import { isOutboxFull, OUTBOX_FULL_TEXT } from "../offline/outbox/outbox-full";
import { isLimitReached } from "../subscription/limit-help-model";
import {
  ACCESS_DENIED_TEXT,
  CHANGE_FAILED_TEXT,
  CHANGE_FAULT_UNKNOWN,
  commonFailureMessage,
  isConnectionFailure,
  rpcErrorCode,
  rpcErrorReason,
  readErrorMessage,
} from "../lib/rpc-error";

/** What a 503 of a catalog read says: nothing was changed, the read can be tried again. */
export const CATALOG_UNAVAILABLE_TEXT =
  "O catálogo está temporariamente indisponível. Tente novamente.";

/**
 * The same product named again with other data than the first try, which was saved: the list (under the veil of the
 * dialog, read again) shows the saved one.
 */
const PRODUCT_ALREADY_CREATED =
  "Este produto já foi cadastrado, com outros dados. Feche e confira na lista antes de cadastrar de novo.";

export function isProductAlreadyCreated(error: unknown): boolean {
  return (
    rpcErrorCode(error) === "CONFLICT" &&
    rpcErrorReason(error) === "product_create_conflict"
  );
}

/** The plan's active-variant limit refused the new product: the only limit the registration meets. No number, no key (the server sends none) and no way out the screen could not keep (archived still counts). */
export const PRODUCT_LIMIT_REACHED =
  "Seu plano chegou ao limite de variantes. Nada foi cadastrado.";

/** A refusal of the registration that the server could not name: it does not blame the category. */
const PRODUCT_CREATE_UNKNOWN_CONFLICT =
  "Não foi possível cadastrar o produto agora. Tente novamente.";

/** The reasons that say the chosen category cannot take a product. */
const CATEGORY_REASONS: ReadonlySet<string> = new Set([
  "product_category_unavailable",
  "category_deleted",
  "category_lifecycle_conflict",
]);

/** The registration was refused because of the chosen category: the form opens it, for another to be picked. */
export function isCategoryUnavailable(error: unknown): boolean {
  const reason = rpcErrorReason(error);
  return (
    rpcErrorCode(error) === "CONFLICT" &&
    reason !== undefined &&
    CATEGORY_REASONS.has(reason)
  );
}

const PRODUCTS_LOAD_FAILED =
  "Não foi possível carregar os produtos. Tente novamente.";

export type ProductAction = "archive" | "restore" | "delete";

/** A 503 of a read keeps its text; a direct write may have been saved, so it never invites a second try. */
function unavailableMessage(action: string | undefined): string {
  return action === undefined ? CATALOG_UNAVAILABLE_TEXT : CHANGE_FAULT_UNKNOWN;
}

const PRODUCT_NAME_INVALID = `Informe um nome de produto válido, com até ${formatQuantity(MAX_PRODUCT_NAME_LENGTH)} caracteres e sem símbolos invisíveis.`;
const PRODUCT_DESCRIPTION_INVALID = `A descrição não é válida. Use até ${formatQuantity(MAX_PRODUCT_DESCRIPTION_LENGTH)} caracteres, sem símbolos invisíveis.`;
const PRODUCT_TEXT_INVALID = `Confira o nome (até ${formatQuantity(MAX_PRODUCT_NAME_LENGTH)} caracteres) e a descrição (até ${formatQuantity(MAX_PRODUCT_DESCRIPTION_LENGTH)}): um deles não é válido.`;

/** Only the registration and the edit send a name and a description; the reason says which of the two was refused. */
function productTextMessage(error: unknown): string {
  switch (rpcErrorReason(error)) {
    case "invalid_product_name":
      return PRODUCT_NAME_INVALID;
    case "invalid_product_description":
      return PRODUCT_DESCRIPTION_INVALID;
    default:
      return PRODUCT_TEXT_INVALID;
  }
}

/** A refusal before anything is saved. */
function badRequestMessage(
  error: unknown,
  action: ProductAction | "create" | "update" | undefined
): string {
  switch (action) {
    case undefined:
      return PRODUCTS_LOAD_FAILED;
    case "create":
    case "update":
      return productTextMessage(error);
    case "delete":
      return "O produto não foi excluído. Tente novamente.";
    case "archive":
    case "restore":
      return "O produto não foi alterado. Tente novamente.";
    default:
      return action satisfies never;
  }
}

/** What a refused archive or restore says while the list was not read again: it never claims a read that did not happen. */
export const PRODUCT_CHANGED_ASK_REFRESH =
  "O produto mudou em outro lugar. Atualize a lista e tente novamente.";

function actionRereadsList(
  action: ProductAction | "create" | "update" | undefined
): boolean {
  return action === "archive" || action === "restore";
}

/** The refusal whose text claims the list was read again: it may say so only once that read is done. */
export function productErrorClaimsReread(
  error: unknown,
  action: ProductAction | "create" | "update" | undefined
): boolean {
  return rpcErrorCode(error) === "CONFLICT" && actionRereadsList(action);
}

/** A CONFLICT says what the screen can claim for the action that met it: archiving and restoring read the list again. */
function conflictMessage(
  error: unknown,
  action: ProductAction | "create" | "update" | undefined
): string {
  if (action === "create") {
    return isCategoryUnavailable(error)
      ? `A categoria selecionada não está mais disponível. Escolha outra em ${MORE_DETAILS_TEXT} e tente novamente.`
      : PRODUCT_CREATE_UNKNOWN_CONFLICT;
  }
  if (action === "update") {
    return "A categoria pode ter sido arquivada ou o produto mudou. Confira os dados e tente novamente.";
  }
  if (actionRereadsList(action)) {
    return "O produto mudou em outro lugar. A lista foi atualizada.";
  }
  return PRODUCT_CHANGED_ASK_REFRESH;
}

/**
 * An edit, archive, restore or delete that got no answer may have been saved, so the text never says it was not (a 5xx
 * says the same through `commonFailureMessage`). A read has nothing to save. The registration asks for no `directWrite`,
 * so a 500, 502 or 504 keeps its own text (a 503 says the doubt, by `unavailableMessage`): while its form stays open it names the
 * product, the variant and the stock command once and the server reads what it stored, so the same try again writes
 * nothing twice; the list read again after the failure shows the product if a new opening of the form must not repeat it.
 */
function isWriteInDoubt(
  error: unknown,
  action: ProductAction | "create" | "update" | undefined
): boolean {
  return (
    action !== undefined && action !== "create" && isConnectionFailure(error)
  );
}

/** What the person is told when a product call fails; no action means the list could not be read. */
export function productErrorMessage(
  error: unknown,
  action?: ProductAction | "create" | "update"
): string {
  if (isOutboxFull(error)) {
    return OUTBOX_FULL_TEXT;
  }
  if (isProductAlreadyCreated(error)) {
    return PRODUCT_ALREADY_CREATED;
  }
  const common = commonFailureMessage(
    error,
    action === undefined ? "os produtos" : undefined,
    { directWrite: action !== undefined && action !== "create" }
  );
  if (common !== undefined) {
    return common;
  }
  const code = rpcErrorCode(error);
  if (code === "UNAUTHORIZED") {
    return action === undefined
      ? "Não foi possível carregar os produtos."
      : "O produto não foi alterado.";
  }
  if (code === "FORBIDDEN") {
    return ACCESS_DENIED_TEXT;
  }
  if (code === "BAD_REQUEST") {
    return badRequestMessage(error, action);
  }
  if (code === "NOT_FOUND") {
    return "O produto não existe mais nesta loja.";
  }
  if (isWriteInDoubt(error, action)) {
    return CHANGE_FAULT_UNKNOWN;
  }
  if (action === "create" && isLimitReached(error)) {
    return PRODUCT_LIMIT_REACHED;
  }
  if (code === "CONFLICT") {
    return conflictMessage(error, action);
  }
  if (code === "SERVICE_UNAVAILABLE") {
    return unavailableMessage(action);
  }
  return action === undefined
    ? readErrorMessage(error, "os produtos")
    : CHANGE_FAILED_TEXT;
}

/** What the dialog of "Excluir produto" says of a refusal, and what the screen does besides saying it. */
export interface ProductDeleteRefusal {
  /** The balance is not zero: the message carries the way to the stock. */
  toStock: boolean;
  /** The list may be out of date (the product changed or left): it is read again. */
  reread: boolean;
  text: string;
}

const TOO_SOON = "daqui a pouco";

/** The delete dialog closed because the list read again no longer has the product: another device changed it. */
export function productLeftListNotice(name: string): string {
  return `“${name}” mudou em outro aparelho e saiu desta lista.`;
}

/** Same, after a send that got no answer: the delete may be what took the product out. */
export function productLeftListUnconfirmedNotice(name: string): string {
  return `“${name}” saiu desta lista. A exclusão pode ter sido concluída.`;
}

/** The time the hour's ceiling opens again, rounded up to the minute so it never says a time earlier than the real one. */
function releaseTime(retryAfterSeconds: unknown, now: Date): string {
  if (
    typeof retryAfterSeconds !== "number" ||
    !Number.isFinite(retryAfterSeconds)
  ) {
    return TOO_SOON;
  }
  const minute = 60_000;
  const at = new Date(
    Math.ceil(
      (now.getTime() + Math.max(1, retryAfterSeconds) * 1000) / minute
    ) * minute
  );
  return clockPartsInTimezone(at, null).time;
}

function retryAfterOf(error: unknown): unknown {
  if (typeof error !== "object" || error === null || !("data" in error)) {
    return undefined;
  }
  const { data } = error as { data?: { retryAfterSeconds?: unknown } | null };
  return data?.retryAfterSeconds;
}

/** The balance of the product when the server refused for it, or `null` when it could not be read. */
function stockText(balance: number | null): string {
  return balance === null ? "estoque" : `${formatQuantity(balance)} em estoque`;
}

/**
 * The refusal of `product.delete`, in the words of the dialog. `balance` is the quantity in stock the screen read after
 * a refusal for the balance (the server does not send it); `now` is the clock the hour of the ceiling counts from.
 */
export function productDeleteRefusal(
  error: unknown,
  name: string,
  balance: number | null,
  now: Date
): ProductDeleteRefusal {
  const code = rpcErrorCode(error);
  const reason = rpcErrorReason(error);
  if (code === "CONFLICT" && reason === "product_stock_not_empty") {
    return {
      reread: false,
      text: `Não dá para excluir “${name}” porque ele ainda tem ${stockText(balance)}. Zere o estoque na baixa ou na contagem e tente novamente.`,
      toStock: true,
    };
  }
  if (
    code === "TOO_MANY_REQUESTS" &&
    reason === "product_delete_rate_limited"
  ) {
    const when = releaseTime(retryAfterOf(error), now);
    return {
      reread: false,
      text:
        when === TOO_SOON
          ? "Você excluiu muitos produtos agora. Tente novamente daqui a pouco."
          : `Você excluiu muitos produtos agora. Tente novamente às ${when}.`,
      toStock: false,
    };
  }
  if (
    code === "CONFLICT" &&
    (reason === "product_version_conflict" ||
      reason === "product_lifecycle_conflict")
  ) {
    return {
      reread: true,
      text: `“${name}” mudou em outro aparelho. Confira e tente novamente.`,
      toStock: false,
    };
  }
  if (isConnectionFailure(error)) {
    return { reread: true, text: CHANGE_FAULT_UNKNOWN, toStock: false };
  }
  return {
    reread: true,
    text: productErrorMessage(error, "delete"),
    toStock: false,
  };
}
