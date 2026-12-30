import { isNoAnswer, PLATFORM_CUT_REASON } from "./connection";
import {
  isTransientServerFault,
  TRANSIENT_REASON,
} from "./transient-server-fault";

/** The oRPC error code (BAD_REQUEST, CONFLICT, ...), when the error has one. */
export function rpcErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  const { code } = error as { code?: unknown };
  return typeof code === "string" ? code : undefined;
}

/**
 * Codes of a server that failed or did not answer in time (a 5xx or a timeout), as opposed to one that answered
 * "no" (UNAUTHORIZED, FORBIDDEN, CONFLICT, NOT_FOUND...). Lives here, with the other readers of the oRPC error,
 * because `transient-server-fault.ts` judges the body of a response and has no oRPC code to read.
 */
export const SERVER_FAILURE_CODES: ReadonlySet<string> = new Set([
  "BAD_GATEWAY",
  "GATEWAY_TIMEOUT",
  "INTERNAL_SERVER_ERROR",
  "SERVICE_UNAVAILABLE",
  "TIMEOUT",
]);

export function isServerFailureCode(code: string | undefined): boolean {
  return code !== undefined && SERVER_FAILURE_CODES.has(code);
}

/** The stable domain code the server sends in `error.data.reason`. */
export function rpcErrorReason(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("data" in error)) {
    return undefined;
  }
  const { data } = error as { data?: unknown };
  if (typeof data !== "object" || data === null || !("reason" in data)) {
    return undefined;
  }
  const { reason } = data as { reason?: unknown };
  return typeof reason === "string" ? reason : undefined;
}

/**
 * The server refused the call because the user has not accepted the versions in force of the Terms of
 * Use and of the Privacy Policy (ADR 0100). It is a FORBIDDEN with its own reason, and it is NOT a refused
 * session: nothing local is dropped, the queue waits, and the screen offers `/aceite`.
 */
export function isLegalAcceptanceRefusal(error: unknown): boolean {
  return (
    rpcErrorCode(error) === "FORBIDDEN" &&
    rpcErrorReason(error) === "legal_acceptance_required"
  );
}

/**
 * The server refused the call because the organization was closed (ADR 0081): a FORBIDDEN with its own reason, read
 * before any refused session. The device drops its copy and its leases but keeps the queue, and the screen offers the
 * closed store's panel; the session itself is fine, so nothing goes to the sign-in screen. A FORBIDDEN without this
 * reason is never taken for it.
 */
export function isOrganizationClosedRefusal(error: unknown): boolean {
  return (
    rpcErrorCode(error) === "FORBIDDEN" &&
    rpcErrorReason(error) === "organization_closed"
  );
}

/**
 * The server refused the pull because the session is another user's than the one the tab expected (the lease in use).
 * It is a FORBIDDEN with its own reason, and it is NOT a refused session: nothing local is dropped, the tab looks at
 * the session again and the queue stays.
 */
export function isSessionChangedRefusal(error: unknown): boolean {
  return (
    rpcErrorCode(error) === "FORBIDDEN" &&
    rpcErrorReason(error) === "session_changed"
  );
}

const LEGAL_ACCEPTANCE_MISSING =
  "falta aceitar os Termos de Uso e a Política de Privacidade.";

/** Text of a write refused for the missing legal acceptance. */
export const legalAcceptanceWriteMessage = `Não foi feito: ${LEGAL_ACCEPTANCE_MISSING}`;

/**
 * Shared by every screen error mapper, called before the generic FORBIDDEN one: the refusal for the missing
 * legal acceptance is not a lack of permission, so it must not read as "sua conta não tem acesso". With a
 * `subject` it is a failed read ("Não foi possível carregar {subject}: ..."); without, a failed write.
 * Undefined when the error is not that refusal.
 */
export function legalAcceptanceMessage(
  error: unknown,
  subject?: string
): string | undefined {
  if (!isLegalAcceptanceRefusal(error)) {
    return undefined;
  }
  return subject === undefined
    ? legalAcceptanceWriteMessage
    : `Não foi possível carregar ${subject}: ${LEGAL_ACCEPTANCE_MISSING}`;
}

/**
 * The Worker refused the body of the call for its size (`payload_too_large`, 413): oRPC reads the status as
 * `PAYLOAD_TOO_LARGE`. It is the answer of a size rule, not a failure of the server and not a refusal of the
 * command: the sync splits its batch.
 */
export function isPayloadTooLarge(error: unknown): boolean {
  return rpcErrorCode(error) === "PAYLOAD_TOO_LARGE";
}

const definiteCodes = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "FORBIDDEN",
  "NOT_FOUND",
  "PAYLOAD_TOO_LARGE",
  "UNAUTHORIZED",
]);

/**
 * True when the server answered definitively, which is one of the codes in `definiteCodes` and no other: the
 * command did not take effect. The 413 counts: the Worker answers it before the procedure runs, and a body cut
 * while it is read never reaches the procedure as a complete call. A 429 or another 4xx outside the list, network
 * failures, 5xx and anything unrecognized may have taken effect, so callers must treat them as an unknown outcome.
 */
export function isDefiniteRpcRejection(error: unknown): boolean {
  const code = rpcErrorCode(error);
  return code !== undefined && definiteCodes.has(code);
}

/**
 * The call got no answer from the Worker: no network, a timeout, or a response that was not the Worker's
 * (a captive portal, a proxy). Never a refusal: nothing about the session or the lease follows from it.
 */
export function isConnectionFailure(error: unknown): boolean {
  return isNoAnswer(error);
}

/**
 * A change whose answer the connection cut: it may have been saved, so the text never says it was not. The
 * screen reads again when the connection returns, and never sends the change again by itself.
 */
export const CHANGE_OUTCOME_UNKNOWN =
  "A conexão caiu antes da resposta. Não sabemos se a alteração foi salva. Quando a conexão voltar, a tela é atualizada: confira antes de tentar novamente.";

/** What a FORBIDDEN answer says: the account lacks access to the store or to the action. */
export const ACCESS_DENIED_TEXT =
  "Sua conta não tem acesso a esta loja ou a esta ação.";

/** What a failed write says when the answer has no reason of its own: the change was not made, try again. */
export const CHANGE_FAILED_TEXT =
  "Não foi possível concluir a alteração. Tente novamente.";

/** A failed read with no cause worth telling; also the text for the device's copy, where no connection is involved. */
export function plainReadErrorMessage(subject: string): string {
  return `Não foi possível carregar ${subject}. Tente novamente.`;
}

/** Message for a failed server read: by the oRPC code, or by the lack of an answer. */
export function readErrorMessage(error: unknown, subject: string): string {
  const code = rpcErrorCode(error);
  // the session notice says the rest; here only what did not happen
  if (code === "UNAUTHORIZED") {
    return `Não foi possível carregar ${subject}.`;
  }
  const unaccepted = legalAcceptanceMessage(error, subject);
  if (unaccepted !== undefined) {
    return unaccepted;
  }
  if (code === "FORBIDDEN") {
    return ACCESS_DENIED_TEXT;
  }
  if (isConnectionFailure(error)) {
    return `Não foi possível carregar ${subject}: a conexão falhou. Tente novamente.`;
  }
  return plainReadErrorMessage(subject);
}

/**
 * A READ that failed in a way another try may fix: no answer (`isNoAnswer`, which includes a response without the
 * Worker's mark), the cut of the platform (`isPlatformCut`), `SERVICE_UNAVAILABLE` with no reason or with the
 * transient one the server gives an unexpected fault (`server_busy`; one with another reason, like
 * `billing_not_configured`, is not tried again), or a 5xx with no reason of its own (the 500 of an error nobody
 * named). A 4xx is the server's answer: trying again says the same. A 429 above all: the tab waits for its
 * `Retry-After` (`read-gate.ts`), and the screen says so at once.
 */
export function isTransientReadFailure(error: unknown): boolean {
  if (isNoAnswer(error) || isPlatformCut(error)) {
    return true;
  }
  const { status } = (error ?? {}) as { status?: unknown };
  return isTransientServerFault({
    code: rpcErrorCode(error),
    reason: rpcErrorReason(error),
    status,
  });
}

/**
 * The platform killed the Worker on the call: the page Cloudflare answers with no mark of the Worker (the CPU limit
 * of the Free plan, 1102, "code had hung": `server_failed` in `connection.ts`, which gives it
 * `PLATFORM_CUT_REASON`). In the regime of the Free plan every call of the Worker dies like this for minutes,
 * whatever it is. Never an answer of the Worker itself, its 503 `server_busy` included: that one is a fault of the
 * call, which may be the same each time it goes. The reason is only ever born in the client (`connection.ts`) and
 * only on a 5xx, so a status below 500 is no cut whatever the reason says.
 */
export function isPlatformCut(error: unknown): boolean {
  const { status } = (error ?? {}) as { status?: unknown };
  return (
    rpcErrorReason(error) === PLATFORM_CUT_REASON &&
    typeof status === "number" &&
    status >= 500
  );
}

/** Any 5xx: a direct write may have been saved before the Worker failed, so it is in doubt whatever the reason says. */
export function isServerFault(error: unknown): boolean {
  const { status } = (error ?? {}) as { status?: unknown };
  return typeof status === "number" && status >= 500;
}

/**
 * A write sent at once (no queue) that the server cut: it may have been saved, so the text never says it was not, and
 * it blames no network. The screen never sends it again by itself (a write with no idempotency key may double).
 */
export const CHANGE_CUT_BY_SERVER =
  "O Polaris está ocupado e não confirmou. Pode ter sido salvo: confira em alguns minutos antes de repetir.";

/** The text of a write the server cut (`isPlatformCut`); undefined for any other error. */
export function serverCutWriteMessage(error: unknown): string | undefined {
  return isPlatformCut(error) ? CHANGE_CUT_BY_SERVER : undefined;
}

/**
 * A direct write (no queue, no idempotency key) that met a 5xx. The Worker's own `server_busy` may come at the COMMIT
 * or after it, and so may any other 5xx: `commonFailureMessage` with `directWrite` says this one for all of them
 * (`directWriteFaultMessage`). The change may be saved, so the text never says it was not and never invites a second
 * try, which could double it.
 */
export const CHANGE_FAULT_UNKNOWN =
  "A alteração não foi confirmada. Pode ter sido salva: confira antes de repetir.";

/** The text of a direct write the Worker answered with a 503 `server_busy` or with no reason (doubt is the safe side), for a caller outside the screens' `directWrite` rule; undefined for any other error. */
export function unconfirmedWriteFaultMessage(
  error: unknown
): string | undefined {
  if (rpcErrorCode(error) !== "SERVICE_UNAVAILABLE") {
    return undefined;
  }
  const reason = rpcErrorReason(error);
  return reason === undefined || reason === TRANSIENT_REASON
    ? CHANGE_FAULT_UNKNOWN
    : undefined;
}

/**
 * The text of a direct write that met a 5xx of any reason (`isServerFault`) or an error that carries only the 503 code
 * (`SERVICE_UNAVAILABLE`, whatever its reason): the change may have been saved. Undefined for any other error.
 */
export function directWriteFaultMessage(error: unknown): string | undefined {
  return isServerFault(error) || rpcErrorCode(error) === "SERVICE_UNAVAILABLE"
    ? CHANGE_FAULT_UNKNOWN
    : undefined;
}

/**
 * A direct write whose outcome is unknown: no answer came (`isConnectionFailure`) or the server failed
 * (`directWriteFaultMessage`: any 5xx, the platform's cut included, or only the 503 code). The one rule a screen asks
 * before it reads the list again instead of saying the change was not made.
 */
export function isDirectWriteInDoubt(error: unknown): boolean {
  return (
    isConnectionFailure(error) || directWriteFaultMessage(error) !== undefined
  );
}

interface CommonFailureOptions {
  /** The call is a direct write: any 5xx says the change may have been saved (`CHANGE_FAULT_UNKNOWN`). */
  directWrite?: boolean;
}

/**
 * What a screen says of a failed call before its own codes: the missing legal acceptance (`legalAcceptanceMessage`)
 * and, for a write (no `subject`), the server's cut (`serverCutWriteMessage`) and, when the screen says it is a direct
 * write, any other 5xx (`directWriteFaultMessage`). Undefined for any other error.
 */
export function commonFailureMessage(
  error: unknown,
  subject?: string,
  options: CommonFailureOptions = {}
): string | undefined {
  const legal = legalAcceptanceMessage(error, subject);
  if (legal !== undefined || subject !== undefined) {
    return legal;
  }
  return (
    serverCutWriteMessage(error) ??
    (options.directWrite ? directWriteFaultMessage(error) : undefined)
  );
}

/**
 * The start every screen's error text shares: `commonFailureMessage` and the call whose answer never came
 * (`isConnectionFailure`). `readSubject` undefined means a direct write, which says `CHANGE_FAULT_UNKNOWN` so that a
 * write that may have been saved never says it was not; with a subject the call is a read, which has nothing to save
 * and says the connection failed (`readErrorMessage`).
 */
export function commonOrInDoubtMessage(
  error: unknown,
  readSubject: string | undefined
): string | undefined {
  const common = commonFailureMessage(error, readSubject, {
    directWrite: readSubject === undefined,
  });
  if (common !== undefined || !isConnectionFailure(error)) {
    return common;
  }
  return readSubject === undefined
    ? CHANGE_FAULT_UNKNOWN
    : readErrorMessage(error, readSubject);
}
