import { MAX_EXPENSE_CATEGORY_NAME_LENGTH } from "@polaris/domain/expenses/expense";
import {
  ACCESS_DENIED_TEXT,
  CHANGE_FAILED_TEXT,
  commonOrInDoubtMessage,
  isConnectionFailure,
  isDirectWriteInDoubt,
  rpcErrorCode,
} from "../lib/rpc-error";

export type ExpenseAction =
  | "category-archive"
  | "category-create"
  | "category-load"
  | "category-rename"
  | "category-restore"
  | "load"
  | "restore"
  | "rule-archive"
  | "rule-load"
  | "rule-restore"
  | "rule-save"
  | "save"
  | "void";

type ErrorSubject = "category" | "expense" | "rule";

function subjectOf(action: ExpenseAction): ErrorSubject {
  if (action.startsWith("category-")) {
    return "category";
  }
  return action.startsWith("rule-") ? "rule" : "expense";
}

function badRequestMessage(action: ExpenseAction): string | null {
  if (action === "save") {
    return "Confira o valor, a descrição e a data da despesa. A data precisa estar entre 2000 e um ano à frente.";
  }
  if (action === "rule-save") {
    return "Confira o valor, a descrição e as datas. O início precisa estar entre 2000 e um ano à frente, e o fim não pode ser antes do início.";
  }
  if (action === "category-create" || action === "category-rename") {
    return `Informe um nome de categoria com até ${MAX_EXPENSE_CATEGORY_NAME_LENGTH} caracteres.`;
  }
  return null;
}

/** What a conflict says happened, and what the screen did about it: the second sentence is true only once the read ended. */
function conflictParts(action: ExpenseAction): { head: string; tail: string } {
  if (action === "category-create" || action === "category-rename") {
    return {
      head: "Já existe uma categoria com esse nome, talvez em Arquivadas, ou ela mudou em outro lugar.",
      tail: "A lista foi atualizada.",
    };
  }
  if (action === "save") {
    return {
      head: "Esta despesa mudou em outro lugar, foi anulada ou a categoria escolhida não está mais disponível.",
      tail: "Os dados foram recarregados; abra a despesa de novo para editar.",
    };
  }
  if (action === "rule-save") {
    return {
      head: "Esta despesa recorrente mudou em outro lugar, ou a categoria escolhida não está mais disponível.",
      tail: "Os dados foram recarregados; abra a recorrência de novo para editar.",
    };
  }
  const subject = subjectOf(action);
  const tail = "A lista foi atualizada.";
  if (subject === "category") {
    return { head: "A categoria mudou em outro lugar.", tail };
  }
  if (subject === "rule") {
    return { head: "A despesa recorrente mudou em outro lugar.", tail };
  }
  return { head: "A despesa mudou em outro lugar.", tail };
}

function conflictMessage(action: ExpenseAction, read: boolean): string {
  const { head, tail } = conflictParts(action);
  return read ? `${head} ${tail}` : head;
}

function notFoundMessage(action: ExpenseAction): string {
  const subject = subjectOf(action);
  if (subject === "category") {
    return "A categoria não existe mais nesta loja.";
  }
  return subject === "rule"
    ? "A despesa recorrente não existe mais nesta loja."
    : "A despesa não existe mais nesta loja.";
}

function fallbackMessage(action: ExpenseAction): string {
  if (action === "category-load") {
    return "Não foi possível carregar as categorias. Tente novamente.";
  }
  if (action === "load") {
    return "Não foi possível carregar as despesas. Tente novamente.";
  }
  if (action === "rule-load") {
    return "Não foi possível carregar as despesas recorrentes. Tente novamente.";
  }
  return CHANGE_FAILED_TEXT;
}

const UNAUTHORIZED_TEXTS: Readonly<Record<ExpenseAction, string>> = {
  "category-archive": "A categoria não foi arquivada.",
  "category-create": "A categoria não foi criada.",
  "category-load": "Não foi possível carregar as categorias.",
  "category-rename": "A categoria não foi renomeada.",
  "category-restore": "A categoria não foi restaurada.",
  load: "Não foi possível carregar as despesas.",
  restore: "A despesa não foi restaurada.",
  "rule-archive": "A regra não foi pausada.",
  "rule-load": "Não foi possível carregar as regras.",
  "rule-restore": "A regra não foi retomada.",
  "rule-save": "A regra não foi salva.",
  save: "A despesa não foi salva.",
  void: "A despesa não foi anulada.",
};

/** What did not happen, without the sentence about the session: the notice of the shell carries that one. */
function unauthorizedText(action: ExpenseAction): string {
  return UNAUTHORIZED_TEXTS[action];
}

/** What each read action loads, for the text of the missing legal acceptance (the other actions are writes). */
const READ_SUBJECTS: Partial<Record<ExpenseAction, string>> = {
  "category-load": "as categorias",
  load: "as despesas",
  "rule-load": "as regras",
};

/** A write that got no answer, a 5xx or a 503: it may have been saved, so the text never says it was not. A read has nothing to save. */
export function isWriteInDoubt(error: unknown, action: ExpenseAction): boolean {
  return READ_SUBJECTS[action] === undefined && isDirectWriteInDoubt(error);
}

/**
 * Portuguese text for a failed expense, expense rule or expense category request. `read` is whether the list the
 * conflict sentence talks about was read again: without it the sentence stops before saying the screen was updated.
 */
export function expenseErrorMessage(
  error: unknown,
  action: ExpenseAction,
  read = true
): string {
  // a lost connection names what the screen lists, not "as regras"
  const subject =
    action === "rule-load" && isConnectionFailure(error)
      ? "as despesas recorrentes"
      : READ_SUBJECTS[action];
  const head = commonOrInDoubtMessage(error, subject);
  if (head !== undefined) {
    return head;
  }
  const code = rpcErrorCode(error);
  if (code === "UNAUTHORIZED") {
    return unauthorizedText(action);
  }
  if (code === "FORBIDDEN") {
    return ACCESS_DENIED_TEXT;
  }
  if (code === "BAD_REQUEST") {
    return badRequestMessage(action) ?? fallbackMessage(action);
  }
  if (code === "CONFLICT") {
    return conflictMessage(action, read);
  }
  if (code === "NOT_FOUND") {
    return notFoundMessage(action);
  }
  if (code === "SERVICE_UNAVAILABLE") {
    return action === "category-load"
      ? "As categorias estão temporariamente indisponíveis. Tente novamente."
      : "As despesas estão temporariamente indisponíveis. Tente novamente.";
  }
  return fallbackMessage(action);
}
