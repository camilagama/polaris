import {
  MAX_GOAL_NAME_LENGTH,
  MAX_GOAL_PERIOD_DAYS,
} from "@polaris/domain/goals/goal";
import {
  CHANGE_FAILED_TEXT,
  CHANGE_FAULT_UNKNOWN,
  commonFailureMessage,
  isConnectionFailure,
  isServerFault,
  rpcErrorCode,
  rpcErrorReason,
} from "../lib/rpc-error";
import { isLimitReached } from "../subscription/limit-help-model";

export type GoalAction = "cancel" | "create" | "history" | "load" | "update";

const BAD_REQUEST_MESSAGES: Partial<Record<GoalAction, string>> = {
  create: `Confira o que a meta mede, o período e o valor da meta. O valor precisa ser maior que zero, o período tem no máximo ${MAX_GOAL_PERIOD_DAYS} dias e o início fica entre 2000 e um ano à frente.`,
  update: `Confira o nome e o valor da meta. O valor precisa ser maior que zero e o nome tem no máximo ${MAX_GOAL_NAME_LENGTH} caracteres.`,
};

const CONFLICT_MESSAGES: Partial<
  Record<GoalAction, { listRead: string; listUnread: string }>
> = {
  cancel: {
    listRead:
      "Esta meta mudou em outro lugar ou já não está em andamento. A lista foi atualizada.",
    listUnread: "Esta meta mudou em outro lugar ou já não está em andamento.",
  },
  update: {
    listRead:
      "Esta meta mudou em outro lugar ou já não está em andamento, então não foi alterada. A lista foi atualizada; abra a meta de novo para editar.",
    listUnread:
      "Esta meta mudou em outro lugar ou já não está em andamento, então não foi alterada.",
  },
};

/** The plan's limit of goals in progress refused the new one (L5 of the corte 1.6): never "try again". */
export const GOAL_LIMIT_REACHED =
  "Seu plano chegou ao limite de metas em andamento. Nada foi criado.";

/**
 * Said after the limit only when a goal in progress or paused can be cancelled: a cancelled goal frees its place, a
 * goal paused by the plan still takes one (T-3 of the corte 1.6).
 */
export const GOAL_LIMIT_CANCEL_HINT = "Cancele uma meta para abrir lugar.";

function fallbackMessage(action: GoalAction): string {
  if (action === "load") {
    return "Não foi possível carregar as metas. Tente novamente.";
  }
  if (action === "history") {
    return "Não foi possível carregar as mudanças da meta. Tente novamente.";
  }
  return CHANGE_FAILED_TEXT;
}

/** What each read action loads, for the text of the missing legal acceptance (the other actions are writes). */
const READ_SUBJECTS: Partial<Record<GoalAction, string>> = {
  history: "as mudanças da meta",
  load: "as metas",
};

function conflictMessage(
  error: unknown,
  action: GoalAction,
  listRead: boolean
): string {
  if (rpcErrorReason(error) === "goal_paused_by_plan") {
    return "Seu plano permite menos metas em andamento do que você tem, então esta meta está pausada e não pode ser editada. Cancele-a ou aguarde o plano permitir.";
  }
  const messages = CONFLICT_MESSAGES[action];
  if (messages === undefined) {
    return fallbackMessage(action);
  }
  return listRead ? messages.listRead : messages.listUnread;
}

/**
 * A write that may have been saved: no answer came, or the server failed (any 5xx, the 503 and the platform's cut
 * included). The answer of a 4xx is the server's "no", and an error with only a code carries no such evidence, except `SERVICE_UNAVAILABLE`, which is a 503.
 */
export function isGoalWriteInDoubt(
  error: unknown,
  action: GoalAction
): boolean {
  return (
    READ_SUBJECTS[action] === undefined &&
    (isConnectionFailure(error) ||
      isServerFault(error) ||
      rpcErrorCode(error) === "SERVICE_UNAVAILABLE")
  );
}

/**
 * Portuguese text for a failed goal request. `listRead` is false when the read that follows a conflict failed: the
 * sentence that says the list was updated is then left out, and the read-error notice under it offers to try again.
 */
export function goalErrorMessage(
  error: unknown,
  action: GoalAction,
  listRead = true
): string {
  const common = commonFailureMessage(error, READ_SUBJECTS[action], {
    directWrite: READ_SUBJECTS[action] === undefined,
  });
  if (common !== undefined) {
    return common;
  }
  if (isGoalWriteInDoubt(error, action)) {
    return CHANGE_FAULT_UNKNOWN;
  }
  const code = rpcErrorCode(error);
  if (code === "UNAUTHORIZED") {
    if (action === "load") {
      return "Não foi possível carregar as metas.";
    }
    return action === "history"
      ? "Não foi possível carregar as mudanças da meta."
      : "A meta não foi alterada.";
  }
  if (code === "FORBIDDEN") {
    return "Sua conta não tem acesso às metas desta loja.";
  }
  if (code === "BAD_REQUEST") {
    return BAD_REQUEST_MESSAGES[action] ?? fallbackMessage(action);
  }
  if (action === "create" && isLimitReached(error)) {
    return GOAL_LIMIT_REACHED;
  }
  if (code === "CONFLICT") {
    return conflictMessage(error, action, listRead);
  }
  if (code === "NOT_FOUND") {
    return "A meta não existe mais nesta loja.";
  }
  if (code === "SERVICE_UNAVAILABLE") {
    return READ_SUBJECTS[action] === undefined
      ? CHANGE_FAULT_UNKNOWN
      : "As metas estão temporariamente indisponíveis. Tente novamente.";
  }
  return fallbackMessage(action);
}
