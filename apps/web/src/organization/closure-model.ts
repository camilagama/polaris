import {
  CLOSURE_RECOVERY_WINDOW_DAYS,
  closureConfirmationMatches,
} from "@polaris/domain/organization/closure";
import { CLOSURE_DELETABLE_AFTER_DAYS } from "@polaris/domain/organization/closure-deadlines";
import { pluralWord } from "../lib/count-text";
import {
  isConnectionFailure,
  isDefiniteRpcRejection,
  isPlatformCut,
  isServerFault,
  legalAcceptanceMessage,
  rpcErrorCode,
  rpcErrorReason,
} from "../lib/rpc-error";
import { SESSION_ENDED_TITLE } from "../lib/session-ended-text";
import { RECENT_LOGIN_MINUTES } from "../offline/runtime/devices-model";

export const CLOSE_SECTION_TITLE = "Encerrar a loja";
export const CLOSE_SECTION_TEXT =
  "Encerrar para de vez as vendas, o estoque e os cadastros desta loja. Você ainda pode baixar seus dados depois.";
export const CLOSE_OPEN_BUTTON = "Encerrar a loja";
export const CLOSE_CONFIRM_BUTTON = "Encerrar a loja";
export const CLOSE_SENDING_BUTTON = "Encerrando…";
export const CLOSE_BACK_BUTTON = "Voltar";
export const CLOSE_WARNINGS_INTRO = "Ao encerrar:";
export const OTHER_DEVICES_TEXT =
  "Se você usa o Polaris em outros aparelhos, abra-os com internet e envie o que estiver guardado antes de encerrar.";
export const NAME_MISSING_TEXT =
  "Digite o nome da loja como aparece acima para habilitar o botão.";
export const QUEUE_CHECKING_TEXT =
  "Conferindo as alterações guardadas neste aparelho…";
export const QUEUE_UNREADABLE_TEXT =
  "Não foi possível conferir as alterações guardadas neste aparelho. Recarregue a página e tente novamente.";
export const BILLING_ON_TEXT =
  "A renovação do plano é cancelada; o painel mostra quando foi confirmada.";
export const BILLING_OFF_TEXT =
  "A cobrança do plano não é cancelada por aqui. Cancele a renovação no provedor de pagamento.";

export const CLOSE_MISMATCH_TEXT =
  "O nome digitado não é o nome da loja. Nada foi encerrado.";
export const CLOSE_NOT_ACTIVE_TEXT =
  "Esta loja não está ativa e não pode ser encerrada agora. Nada foi encerrado.";
export const CLOSE_ALREADY_CLOSED_TEXT =
  "Esta loja já foi encerrada. Veja a loja encerrada.";
export const CLOSE_FORBIDDEN_TEXT =
  "Só o dono da loja pode encerrá-la. Nada foi encerrado.";
export const CLOSE_FRESH_SESSION_TEXT = `Por segurança, para encerrar a loja é preciso ter entrado há menos de ${RECENT_LOGIN_MINUTES} minutos. Saia, entre de novo e encerre a loja. Nada foi encerrado.`;
export const CLOSE_SESSION_TEXT = `${SESSION_ENDED_TITLE}. Entre de novo para encerrar a loja. Nada foi encerrado.`;
export const CLOSE_UNCONFIRMED_TEXT =
  "O encerramento não foi confirmado. A loja pode ter sido encerrada: veja a loja encerrada antes de tentar novamente.";
export const CLOSE_FAILED_TEXT =
  "Não foi possível encerrar a loja. Nada foi encerrado. Tente novamente.";

export function closeDialogTitle(storeName: string): string {
  return `Encerrar a loja ${storeName}`;
}

export const CONFIRMATION_LABEL_LEAD = "Para confirmar, digite o nome da loja:";

export function confirmationLabel(storeName: string): string {
  return `${CONFIRMATION_LABEL_LEAD} ${storeName}`;
}

/** What the server said about the store's renewal; anything but a positive "none" keeps the line. */
export type ClosureRenewal = "none" | "unknown_or_present";

/**
 * The warnings, in order (ADR 0081): what stops at once, the days to undo, the days to download, that the data
 * may be deleted, the fiscal records, and the renewal. Only the last one is conditional: `renewal` is the server's
 * positive answer that the store has no subscription and no renewal (`organization.closureFacts`), and only then,
 * with the flag on, the line is left out. Otherwise (still loading, failed, a renewal that may exist) it stays:
 * `billingSelfService` is the global flag `listMine` gives (BILLING_SELF_SERVICE_ENABLED); on, the server asks the
 * provider to cancel the renewal at the closure and the panel says when it was confirmed (a store whose provider
 * Polaris does not cancel stays `not_handled`), so the text never says it is cancelled already.
 */
export function closureWarnings(
  billingSelfService: boolean,
  renewal: ClosureRenewal = "unknown_or_present"
): string[] {
  const warnings = [
    "Vender, mexer no estoque e cadastrar param na hora. Os aparelhos perdem o acesso sem conexão.",
    `Por ${CLOSURE_RECOVERY_WINDOW_DAYS} dias você pode desfazer o encerramento.`,
    `Por ${CLOSURE_DELETABLE_AFTER_DAYS} dias você ainda entra só para baixar seus dados: vendas, estoque, clientes, despesas, produtos e imagens.`,
    `Depois de ${CLOSURE_DELETABLE_AFTER_DAYS} dias, os dados da loja podem ser apagados e não dá para recuperar.`,
    "Guardar os documentos fiscais é responsabilidade sua. Baixe seus dados antes.",
  ];
  if (billingSelfService && renewal === "none") {
    return warnings;
  }
  return [...warnings, billingSelfService ? BILLING_ON_TEXT : BILLING_OFF_TEXT];
}

export interface QueueCounts {
  pending: number;
  rejected: number;
  sending: number;
}

export type QueueState =
  | { kind: "counted"; counts: QueueCounts }
  | { kind: "unknown" }
  | { kind: "unreadable" };

export interface QueueNotice {
  blocks: boolean;
  lines: string[];
}

export function queueNotice(queue: QueueState): QueueNotice {
  if (queue.kind === "unknown") {
    return { blocks: true, lines: [QUEUE_CHECKING_TEXT] };
  }
  if (queue.kind === "unreadable") {
    return { blocks: true, lines: [QUEUE_UNREADABLE_TEXT] };
  }
  const waiting = queue.counts.pending + queue.counts.sending;
  const { rejected } = queue.counts;
  const lines: string[] = [];
  if (waiting > 0) {
    lines.push(
      `Este aparelho guarda ${waiting} ${pluralWord(waiting, "alteração que o Polaris ainda não recebeu", "alterações que o Polaris ainda não recebeu")}. Envie antes de encerrar.`
    );
  }
  if (rejected > 0) {
    lines.push(
      `Este aparelho tem ${rejected} ${pluralWord(rejected, "registro recusado", "registros recusados")}. Resolva em Precisa de ação antes de encerrar.`
    );
  }
  return { blocks: lines.length > 0, lines };
}

/** The typed name is the store's: case and surrounding spaces aside, as the server compares it. */
function nameConfirmed(typed: string, storeName: string): boolean {
  return closureConfirmationMatches(typed, storeName);
}

export interface CloseGate {
  enabled: boolean;
  reason: "connection" | "queue" | "name" | null;
}

export function closeGate({
  online,
  queue,
  storeName,
  typed,
}: {
  online: boolean;
  queue: QueueState;
  storeName: string;
  typed: string;
}): CloseGate {
  const notice = queueNotice(queue);
  const named = nameConfirmed(typed, storeName);
  if (!online) {
    return { enabled: false, reason: "connection" };
  }
  if (notice.blocks) {
    return { enabled: false, reason: "queue" };
  }
  if (!named) {
    return { enabled: false, reason: "name" };
  }
  return { enabled: true, reason: null };
}

export interface CloseRefusal {
  panelLink: boolean;
  text: string;
}

export function closeRefusal(error: unknown): CloseRefusal {
  if (
    isConnectionFailure(error) ||
    isPlatformCut(error) ||
    isServerFault(error)
  ) {
    return { panelLink: true, text: CLOSE_UNCONFIRMED_TEXT };
  }
  const reason = rpcErrorReason(error);
  if (reason === "closure_confirmation_mismatch") {
    return { panelLink: false, text: CLOSE_MISMATCH_TEXT };
  }
  if (reason === "organization_not_active") {
    return { panelLink: false, text: CLOSE_NOT_ACTIVE_TEXT };
  }
  if (reason === "organization_closed") {
    return { panelLink: true, text: CLOSE_ALREADY_CLOSED_TEXT };
  }
  if (reason === "fresh_session_required") {
    return { panelLink: false, text: CLOSE_FRESH_SESSION_TEXT };
  }
  const unaccepted = legalAcceptanceMessage(error);
  if (unaccepted !== undefined) {
    return { panelLink: false, text: unaccepted };
  }
  const code = rpcErrorCode(error);
  if (code === "FORBIDDEN") {
    return { panelLink: false, text: CLOSE_FORBIDDEN_TEXT };
  }
  if (code === "UNAUTHORIZED") {
    return { panelLink: false, text: CLOSE_SESSION_TEXT };
  }
  return isDefiniteRpcRejection(error)
    ? { panelLink: false, text: CLOSE_FAILED_TEXT }
    : { panelLink: true, text: CLOSE_UNCONFIRMED_TEXT };
}
