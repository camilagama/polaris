import type { DeviceReadModel } from "@polaris/contracts";
import { countText } from "../../lib/count-text";
import { formatInstant } from "../../lib/format";
import {
  isDefiniteRpcRejection,
  legalAcceptanceMessage,
  rpcErrorCode,
  rpcErrorReason,
} from "../../lib/rpc-error";
import {
  SESSION_ENDED_HINT,
  SESSION_ENDED_TITLE,
} from "../../lib/session-ended-text";
import {
  ACCOUNT_UNAVAILABLE_REASONS,
  isBrowserFailure,
  LEGAL_ACCEPTANCE_REASON,
  PLAN_REFUSED_REASON,
  type RuntimeSnapshot,
} from "./offline-runtime";

/**
 * The devices of the signed-in user, as the "Aparelhos" screen shows them. A
 * lost phone keeps a valid offline lease for up to 72 hours; revoking its device
 * is how the person cuts it off: the server refuses everything that device sends
 * from then on (ADR 0044).
 */
export interface DeviceRow {
  id: string;
  /** What the name says the device is, for the icon of the row. */
  kind: DeviceKind;
  /** This is the device the screen is open on: it can only leave through "Sair". */
  isCurrent: boolean;
  labelText: string;
  /** Date and time in full, for the `title` of the short forms. */
  lastSeenText: string;
  /** What follows "Visto por último": "hoje, 14:05", "ontem, 14:05", "há 3 dias" or "em 01/10/2026". */
  lastSeenRecent: string;
  /** The day, with no time: "01/10/2026". */
  registeredDay: string;
  /** Date and time in full, for the `title` of the short form. */
  registeredText: string;
}

export type DeviceKind = "computer" | "phone" | "tablet" | "unknown";

/**
 * Limit of what the name carries: the server only knows the system from the headers, so an Android tablet arrives as
 * "Android" and is a phone here, and Safari on an iPad in desktop mode says "Macintosh" and arrives as "Safari no
 * Mac", a computer here. Nothing in the request tells those apart, so the detection stays as it is. Both tables follow
 * `DEVICE_FAMILY_LABELS` of `server/device-family-label.ts`, and `server/device-family-label.test.ts` fails when one of them differs.
 */
export const KIND_BY_SYSTEM: Readonly<Record<string, DeviceKind>> = {
  Android: "phone",
  ChromeOS: "computer",
  iPad: "tablet",
  iPhone: "phone",
  Linux: "computer",
  Mac: "computer",
  Windows: "computer",
};

export const FAMILY_BROWSERS: ReadonlySet<string> = new Set([
  "Chrome",
  "Edge",
  "Firefox",
  "Navegador",
  "Opera",
  "Safari",
  "Samsung Internet",
]);

/**
 * The server names a device it was not told the name of by browser and system ("Chrome no Android", from a closed
 * table in `server/device-family-label.ts`); the system is the only thing it knows about the kind, and an Android
 * tablet is a phone for it. Only a name of exactly that shape says anything: one the person typed ("Loja no Mac"), or
 * none, leaves the neutral icon.
 */
export function deviceKind(label: string | null): DeviceKind {
  const [browser, system, ...rest] = (label ?? "").trim().split(" no ");
  if (rest.length > 0 || !(browser && system && FAMILY_BROWSERS.has(browser))) {
    return "unknown";
  }
  return KIND_BY_SYSTEM[system] ?? "unknown";
}

const MS_PER_DAY = 86_400_000;
/** Up to this many days back the last use reads as "há N dias"; after that it is the date. */
const RECENT_DAYS = 6;
const dayFormatter = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" });
const timeFormatter = new Intl.DateTimeFormat("pt-BR", {
  hour: "2-digit",
  hourCycle: "h23",
  minute: "2-digit",
});

function calendarDay(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

/** The day of an instant in the device zone, without the time ("01/10/2026"); a value that is no instant is shown as it came. */
export function formatInstantDay(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : dayFormatter.format(date);
}

/**
 * When a device was last seen, for a person and not for a log: the hour on today and yesterday, the count of days up to
 * a week, the date after that. Days are those of the device zone, so "hoje" is the day the person is living.
 */
export function formatLastSeen(value: string, now: Date): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  const days = Math.round((calendarDay(now) - calendarDay(date)) / MS_PER_DAY);
  if (days <= 0) {
    return `hoje, ${timeFormatter.format(date)}`;
  }
  if (days === 1) {
    return `ontem, ${timeFormatter.format(date)}`;
  }
  if (days <= RECENT_DAYS) {
    return `há ${days} dias`;
  }
  return `em ${dayFormatter.format(date)}`;
}

/** This device first, then the most recently seen; revoked devices are not shown. */
export function deviceRows(
  devices: readonly DeviceReadModel[],
  currentDeviceId: string | null,
  now: Date = new Date()
): DeviceRow[] {
  return devices
    .filter((device) => device.revokedAt === null)
    .map((device) => ({
      device,
      isCurrent: device.id === currentDeviceId,
    }))
    .sort(
      (a, b) =>
        Number(b.isCurrent) - Number(a.isCurrent) ||
        b.device.lastSeenAt.localeCompare(a.device.lastSeenAt) ||
        a.device.id.localeCompare(b.device.id)
    )
    .map(({ device, isCurrent }) => ({
      id: device.id,
      isCurrent,
      kind: deviceKind(device.label),
      labelText: device.label?.trim() || "Aparelho sem nome",
      lastSeenRecent: formatLastSeen(device.lastSeenAt, now),
      lastSeenText: formatInstant(device.lastSeenAt),
      registeredDay: formatInstantDay(device.createdAt),
      registeredText: formatInstant(device.createdAt),
    }));
}

/**
 * How recent a login must be to revoke another device or end the other
 * sessions. The server decides (FRESH_SESSION_MAX_AGE_MILLISECONDS); this only
 * words the text, and a test keeps the two equal.
 */
export const RECENT_LOGIN_MINUTES = 15;

/** The confirmation says it in two parts: what is lost (ink) and when to use it. */
export const REVOKE_WARNING =
  "Ele perde o acesso e o que ainda não enviou (vendas, cadastros, movimentos) não será aceito. Não dá para desfazer.";
export const REVOKE_WARNING_NOTE =
  "Use para aparelho perdido ou roubado. Se ele estiver sem conexão, só perde o acesso quando conectar.";
export const REVOKE_TITLE = "Revogar este aparelho?";

/** The way out for someone who lost the phone and the runtime does not know this browser's device yet. */
export const RECOGNIZING_TEXT =
  "Estamos reconhecendo este aparelho. Os botões liberam em instantes.";
/** The runtime is still getting ready in the browser, but took longer than RECOGNIZING_PATIENCE_MS. */
export const RECOGNIZING_SLOW_TEXT =
  "Não foi possível reconhecer este aparelho agora. Recarregue a página ou tente novamente com uma conexão melhor.";
/** The plan of the store does not include the offline mode: the sentence the Pendências screen uses for the same cause. */
export const RECOGNIZING_PLAN_TEXT = "Usar sem conexão faz parte do plano Pro.";
/** The Aparelhos line for the same cause: the shared plan sentence plus what it costs here, since without the runtime the screen cannot tell which row is this browser. */
export const RECOGNIZING_PLAN_REVOKE_TEXT = `${RECOGNIZING_PLAN_TEXT} Sem o plano, não dá para revogar aparelhos por aqui.`;
/** The legal acceptance is pending: accepting is the way out. */
export const RECOGNIZING_LEGAL_TEXT =
  "Aceite os Termos de Uso e a Política de Privacidade para reconhecer este aparelho.";
/** The session, the account or the store no longer allows this browser: signing in again is the way out. */
export const RECOGNIZING_ACCOUNT_TEXT =
  "Entre de novo para reconhecer este aparelho.";
/** The runtime is unavailable or absent: waiting will not help, and revoking needs it. */
export const RECOGNIZING_UNAVAILABLE_TEXT =
  "Este navegador não conseguiu preparar o uso sem conexão, e sem isso não dá para revogar aparelhos por aqui. Recarregue a página ou tente em outro celular ou computador em que o Polaris funcione.";
/** How long the screen waits for the runtime before it stops promising "em instantes". */
export const RECOGNIZING_PATIENCE_MS = 5000;

export type Recognition = "slow" | "unavailable" | "waiting";

/**
 * What the screen says while it still does not know which row is this browser.
 * No runtime (null) or one unavailable because of the browser will not get
 * better by waiting; one unavailable for the account, the store or the plan is
 * not the browser's fault, so it gets the neutral sentence ("slow"). One that is
 * still preparing is "waiting", and "slow" once the patience ran out.
 */
export function recognitionState(
  slow: boolean,
  phase: RuntimeSnapshot["phase"] | null,
  reason: string | null = null
): Recognition {
  if (phase === null) {
    return "unavailable";
  }
  if (phase === "unavailable") {
    return isBrowserFailure(reason) ? "unavailable" : "slow";
  }
  return slow ? "slow" : "waiting";
}

/**
 * The sentence for a state that is not "waiting". "slow" also covers a runtime that is unavailable for a reason that is
 * not the browser's, and for those the connection is not the cause, so each says what to do instead. Only a runtime
 * still preparing keeps the sentence about the connection.
 */
export function recognitionText(
  state: Recognition,
  phase: RuntimeSnapshot["phase"] | null,
  reason: string | null = null
): string {
  if (state === "waiting") {
    return RECOGNIZING_TEXT;
  }
  if (state === "unavailable") {
    return RECOGNIZING_UNAVAILABLE_TEXT;
  }
  if (phase !== "unavailable" || reason === null) {
    return RECOGNIZING_SLOW_TEXT;
  }
  if (reason === PLAN_REFUSED_REASON) {
    return RECOGNIZING_PLAN_REVOKE_TEXT;
  }
  if (reason === LEGAL_ACCEPTANCE_REASON) {
    return RECOGNIZING_LEGAL_TEXT;
  }
  return ACCOUNT_UNAVAILABLE_REASONS.has(reason)
    ? RECOGNIZING_ACCOUNT_TEXT
    : RECOGNIZING_SLOW_TEXT;
}

export const SESSION_GONE_LIST_TEXT = "Entre de novo para usar esta lista.";

export const END_OTHER_SESSIONS_LABEL = "Encerrar também as outras sessões";
export const END_OTHER_SESSIONS_HELP =
  "Sai da sua conta em todos os outros celulares e computadores, menos neste. Eles vão pedir para entrar de novo. Marque se acha que alguém entrou na sua conta.";
export const END_OTHER_SESSIONS_WARNING =
  "Quem estiver usando sua conta em outro aparelho será desconectado agora.";

export function confirmLabel(endOtherSessions: boolean): string {
  return endOtherSessions
    ? "Revogar e encerrar outras sessões"
    : "Revogar aparelho";
}

export const KEEP_DEVICE_LABEL = "Manter aparelho";

export const LOADING_TEXT = "Carregando seus aparelhos…";
export const EMPTY_TITLE = "Nenhum aparelho registrado nesta conta.";
export const EMPTY_SUPPORT =
  "Um aparelho aparece aqui depois que você abre o Polaris nele com conexão.";
export const OFFLINE_TEXT =
  "Sem conexão. Para revogar um aparelho ou encerrar sessões, conecte-se. Nada fica guardado para depois.";
const UNCERTAIN_TEXT =
  "Não conseguimos confirmar se o aparelho foi revogado. Feche este aviso e olhe a lista. Se o aparelho ainda aparecer, revogue de novo. Repetir é seguro.";
export const REVOKING_LABEL = "Revogando…";

/** What a revocation did: one sentence per count that is not zero. */
export function revokedMessage(counts: {
  grants: number;
  sessions: number;
}): string {
  const parts = ["Aparelho revogado."];
  if (counts.grants > 0) {
    parts.push(
      `${countText(counts.grants, "permissão de uso sem conexão cancelada", "permissões de uso sem conexão canceladas")}.`
    );
  }
  if (counts.sessions > 0) {
    parts.push(
      `${countText(counts.sessions, "acesso encerrado", "acessos encerrados")}.`
    );
  }
  return parts.join(" ");
}

export const SESSION_ENDED_PANEL = {
  body: "O aparelho que você revogou usava a mesma sessão deste navegador, então ela foi encerrada. A revogação foi feita. Para continuar, entre de novo.",
  keptWork:
    "As alterações que estavam guardadas neste aparelho continuam nele. Elas são enviadas quando você entrar de novo, com conexão.",
  title: "Este navegador saiu da sua conta",
} as const;

/** Which way "Entrar de novo" goes: the session is still alive but old, or already gone. */
type SignInAgain = "session_gone" | "session_old";

export interface SignInAgainPanel {
  body: string;
  kind: SignInAgain;
  title: string;
}

export const SESSION_OLD_PANEL: SignInAgainPanel = {
  body: `Por segurança, para revogar outro aparelho ou encerrar as outras sessões, é preciso ter entrado há menos de ${RECENT_LOGIN_MINUTES} minutos. Nada foi revogado. Entre de novo e volte aqui para revogar, logo depois de entrar.`,
  kind: "session_old",
  title: "Entre de novo para continuar",
};

export const SESSION_GONE_PANEL: SignInAgainPanel = {
  body: `Nada foi alterado. ${SESSION_ENDED_HINT}`,
  kind: "session_gone",
  title: SESSION_ENDED_TITLE,
};

/** The list could not be read because the session is gone: no action was taken, so nothing to say about "nada foi alterado". */
export const SESSION_GONE_LOAD_PANEL: SignInAgainPanel = {
  body: SESSION_ENDED_HINT,
  kind: "session_gone",
  title: SESSION_ENDED_TITLE,
};

export function devicesLoadError(error: unknown): string {
  return rpcErrorCode(error) === "UNAUTHORIZED"
    ? `${SESSION_ENDED_TITLE}. ${SESSION_ENDED_HINT}`
    : "Não foi possível carregar os aparelhos. Verifique a conexão e tente novamente.";
}

/** The panel a refusal of the session asks for, if it is one; nothing else is. */
export function signInAgainPanel(error: unknown): SignInAgainPanel | null {
  if (rpcErrorCode(error) === "UNAUTHORIZED") {
    return SESSION_GONE_PANEL;
  }
  if (
    rpcErrorCode(error) === "FORBIDDEN" &&
    rpcErrorReason(error) === "fresh_session_required"
  ) {
    return SESSION_OLD_PANEL;
  }
  return null;
}

const REVOKE_GONE_TEXT = "Este aparelho já não existe ou já foi revogado.";
const LIST_UPDATED_SENTENCE = " Atualizamos a lista.";

export type RevokeFailure =
  | { kind: "message"; text: string; uncertain: boolean }
  | { kind: "sign_in_again"; panel: SignInAgainPanel };

/**
 * What a failed revocation means for the screen. Only a definite answer from the server
 * (`isDefiniteRpcRejection`) says nothing changed; a network failure, a 5xx, a 429 or another 4xx outside that
 * list may have taken effect, so it never claims either (repeating is safe: the revocation is idempotent).
 */
export function revokeFailure(error: unknown): RevokeFailure {
  const panel = signInAgainPanel(error);
  if (panel) {
    return { kind: "sign_in_again", panel };
  }
  if (!isDefiniteRpcRejection(error)) {
    return { kind: "message", text: UNCERTAIN_TEXT, uncertain: true };
  }
  // a write like any other: with the acceptance pending the server refuses it, and the screen says why
  const unaccepted = legalAcceptanceMessage(error);
  if (unaccepted !== undefined) {
    return { kind: "message", text: unaccepted, uncertain: false };
  }
  return {
    kind: "message",
    text:
      rpcErrorCode(error) === "NOT_FOUND"
        ? `${REVOKE_GONE_TEXT}${LIST_UPDATED_SENTENCE}`
        : "Não foi possível revogar este aparelho. Nada foi alterado.",
    uncertain: false,
  };
}

/** What a refusal that promised "Atualizamos a lista." says once the read it promised failed. Null if it promised none. */
export function listUpdatePromise(
  text: string
): { full: string; unread: string } | null {
  return text.endsWith(LIST_UPDATED_SENTENCE)
    ? { full: text, unread: text.slice(0, -LIST_UPDATED_SENTENCE.length) }
    : null;
}
