import {
  type CategoryReadModel,
  categoryNameCodePointLength,
} from "@polaris/contracts";
import { MAX_CATEGORY_NAME_LENGTH } from "@polaris/domain/catalog/category";
import {
  ACCESS_DENIED_TEXT,
  CHANGE_FAILED_TEXT,
  commonOrInDoubtMessage,
  isDirectWriteInDoubt,
  rpcErrorCode,
  rpcErrorReason,
} from "../lib/rpc-error";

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

const LOAD_FAILED_TEXT = "Não foi possível carregar as categorias.";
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

/**
 * A refusal of a removal that sending again would only repeat. No answer, a 5xx and too many requests are not one:
 * trying again makes sense there.
 */
export function categoryRefusalIsFinal(error: unknown): boolean {
  const code = rpcErrorCode(error);
  return (
    categoryErrorRereadsList(error) ||
    code === "CONFLICT" ||
    code === "FORBIDDEN"
  );
}

function conflictMessage(
  error: unknown,
  action: CategoryFailure | undefined,
  name: string
): string {
  if (categoryIsGone(error)) {
    return GONE_ELSEWHERE_TEXT;
  }
  if (action === "create" || action === "rename") {
    return "Já existe uma categoria com esse nome nesta loja. Veja também Arquivadas e Excluídas. Nome de categoria excluída não pode ser usado de novo.";
  }
  if (action === "restore") {
    return "Categorias excluídas não podem ser restauradas.";
  }
  if (action === "delete") {
    return `“${name}” não pode ser excluída: há produtos nela, e os excluídos também contam. Se não der para trocar a categoria deles, deixe-a arquivada.`;
  }
  return "O estado da categoria mudou. Atualize a lista e tente novamente.";
}

/**
 * A write whose answer did not come (no answer, any 5xx, a 503 with no status): it may have been saved, so the
 * screen reads the list again and never says it was not.
 */
export function categoryWriteInDoubt(error: unknown): boolean {
  return isDirectWriteInDoubt(error);
}

/**
 * What the screen says when a call fails: `undefined` is the failure of reading the list. `name` is the one the row
 * of a removal showed.
 */
export function categoryErrorMessage(
  error: unknown,
  action?: CategoryFailure,
  name = ""
): string {
  const head = commonOrInDoubtMessage(
    error,
    action === undefined ? "as categorias" : undefined
  );
  if (head !== undefined) {
    return head;
  }
  const code = rpcErrorCode(error);
  if (code === "UNAUTHORIZED") {
    return action === undefined
      ? LOAD_FAILED_TEXT
      : "A categoria não foi alterada.";
  }
  if (code === "FORBIDDEN") {
    return ACCESS_DENIED_TEXT;
  }
  if (code === "CONFLICT") {
    return conflictMessage(error, action, name);
  }
  if (code === "NOT_FOUND") {
    return action === undefined
      ? "A categoria não existe mais nesta loja."
      : NOT_FOUND_TEXT;
  }
  if (code === "SERVICE_UNAVAILABLE") {
    return "As categorias estão temporariamente indisponíveis. Tente novamente.";
  }
  return action === undefined
    ? `${LOAD_FAILED_TEXT} Tente novamente.`
    : CHANGE_FAILED_TEXT;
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
