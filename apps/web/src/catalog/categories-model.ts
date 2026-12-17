import {
  type CategoryReadModel,
  categoryNameCodePointLength,
} from "@polaris/contracts";
import { MAX_CATEGORY_NAME_LENGTH } from "@polaris/domain/catalog/category";
import {
  ACCESS_DENIED_TEXT,
  CHANGE_FAILED_TEXT,
  CHANGE_FAULT_UNKNOWN,
  commonFailureMessage,
  isConnectionFailure,
  isPlatformCut,
  isServerFault,
  rpcErrorCode,
  rpcErrorReason,
} from "../lib/rpc-error";
import { CATALOG_UNAVAILABLE_TEXT } from "./product-errors";

export type CategoryListStatus = "active" | "archived" | "deleted";
export type CategoryAction = "archive" | "delete" | "restore";

export const STATUS_OPTIONS: ReadonlyArray<
  readonly [CategoryListStatus, string]
> = [
  ["active", "Ativas"],
  ["archived", "Arquivadas"],
  ["deleted", "Excluídas"],
];

export const STATUS_LABELS: Record<CategoryReadModel["status"], string> = {
  active: "Ativa",
  archived: "Arquivada",
  deleted: "Excluída",
};

export const EMPTY_TEXT: Record<
  CategoryListStatus,
  { support?: string; title: string }
> = {
  active: {
    support: "Adicione a primeira do catálogo.",
    title: "Nenhuma categoria ativa.",
  },
  archived: { title: "Nenhuma categoria arquivada." },
  deleted: { title: "Nenhuma categoria excluída." },
};

export function categoryNameIsTooLong(name: string): boolean {
  return categoryNameCodePointLength(name) > MAX_CATEGORY_NAME_LENGTH;
}

export function categoryNameCountLabel(name: string): string {
  const count = categoryNameCodePointLength(name);
  return count > MAX_CATEGORY_NAME_LENGTH
    ? `Limite de ${MAX_CATEGORY_NAME_LENGTH} caracteres excedido (${count}).`
    : `${count}/${MAX_CATEGORY_NAME_LENGTH} caracteres`;
}

export type CategoryFailure = CategoryAction | "create" | "rename";

const GONE_REASONS: ReadonlySet<string> = new Set([
  "category_deleted",
  "category_lifecycle_conflict",
]);

const LIST_REFRESHED_SENTENCE = " A lista foi atualizada.";
const GONE_ELSEWHERE_TEXT = `Esta categoria foi excluída em outro lugar.${LIST_REFRESHED_SENTENCE}`;
const NOT_FOUND_TEXT = `A categoria não existe mais nesta loja.${LIST_REFRESHED_SENTENCE}`;

function categoryIsGone(error: unknown): boolean {
  const reason = rpcErrorReason(error);
  return (
    rpcErrorCode(error) === "CONFLICT" &&
    reason !== undefined &&
    GONE_REASONS.has(reason)
  );
}

/**
 * The refusal says the category is not what the list shows (deleted or gone), so the screen reads the list again.
 * A real name conflict, a category in use and every other failure leave the list as it is.
 */
export function categoryErrorRereadsList(error: unknown): boolean {
  return categoryIsGone(error) || rpcErrorCode(error) === "NOT_FOUND";
}

function conflictMessage(error: unknown, action?: CategoryFailure): string {
  if (categoryIsGone(error)) {
    return GONE_ELSEWHERE_TEXT;
  }
  if (action === "create" || action === "rename") {
    return "Já existe uma categoria com esse nome nesta loja.";
  }
  if (action === "restore") {
    return "Categorias excluídas não podem ser restauradas.";
  }
  if (action === "delete") {
    return "Desvincule os produtos desta categoria antes de excluí-la.";
  }
  return "O estado da categoria mudou. Atualize a lista e tente novamente.";
}

/**
 * A write whose answer did not come (no answer, any 5xx, the cut of the platform): it may have been saved, so the
 * screen reads the list again and never says it was not.
 */
export function categoryWriteInDoubt(error: unknown): boolean {
  return (
    isConnectionFailure(error) ||
    isServerFault(error) ||
    isPlatformCut(error) ||
    rpcErrorCode(error) === "SERVICE_UNAVAILABLE"
  );
}

/** What the screen says when a call fails: `undefined` is the failure of reading the list. */
export function categoryErrorMessage(
  error: unknown,
  action?: CategoryFailure
): string {
  const common = commonFailureMessage(
    error,
    action === undefined ? "as categorias" : undefined,
    { directWrite: action !== undefined }
  );
  if (common !== undefined) {
    return common;
  }
  if (
    action !== undefined &&
    (isConnectionFailure(error) || isServerFault(error))
  ) {
    return CHANGE_FAULT_UNKNOWN;
  }
  const code = rpcErrorCode(error);
  if (code === "UNAUTHORIZED") {
    return action === undefined
      ? "Não foi possível carregar as categorias."
      : "A categoria não foi alterada.";
  }
  if (code === "FORBIDDEN") {
    return ACCESS_DENIED_TEXT;
  }
  if (code === "CONFLICT") {
    return conflictMessage(error, action);
  }
  if (code === "NOT_FOUND") {
    return action === undefined
      ? "A categoria não existe mais nesta loja."
      : NOT_FOUND_TEXT;
  }
  if (code === "SERVICE_UNAVAILABLE") {
    return action === undefined
      ? CATALOG_UNAVAILABLE_TEXT
      : CHANGE_FAULT_UNKNOWN;
  }
  return CHANGE_FAILED_TEXT;
}

/**
 * What the screen says when a refusal made it read the list again: "A lista foi atualizada." is said only when that
 * read finished, otherwise the first sentence stands alone and the read-error notice under it offers to try again.
 */
export function categoryRefusalMessage(
  error: unknown,
  action: CategoryFailure,
  listRead: boolean
): string {
  const message = categoryErrorMessage(error, action);
  return !listRead && message.endsWith(LIST_REFRESHED_SENTENCE)
    ? message.slice(0, -LIST_REFRESHED_SENTENCE.length)
    : message;
}

/** The notice of an action that went through. */
export function categoryActionNotice(
  action: CategoryAction,
  name: string,
  changed: boolean
): string {
  if (!changed) {
    return `A categoria “${name}” já estava nesse estado.`;
  }
  switch (action) {
    case "archive":
      return `Categoria “${name}” arquivada.`;
    case "delete":
      return `Categoria “${name}” excluída.`;
    default:
      return `Categoria “${name}” restaurada.`;
  }
}
