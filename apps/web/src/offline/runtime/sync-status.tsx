import CheckIcon from "lucide-react/dist/esm/icons/check";
import CloudOffIcon from "lucide-react/dist/esm/icons/cloud-off";
import RefreshCwIcon from "lucide-react/dist/esm/icons/refresh-cw";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import { countText } from "@/lib/count-text";
import { formatQuantity } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge } from "@/ui/badge";
import { OUTBOX_MAX_PENDING } from "../outbox/command";
import { OUTBOX_NEAR_LIMIT } from "../outbox/outbox-full";
import { RECOGNIZING_PLAN_TEXT } from "./devices-model";
import { PLAN_REFUSED_REASON, type RuntimeSnapshot } from "./offline-runtime";
import { useRuntimeSnapshot } from "./runtime-context";

/**
 * The state of the offline work, in the header (Phase 5 wiring): whether the
 * device is online, how much is waiting to be sent and whether something needs a
 * person. A refused operation turns the chip into a link to the attention panel.
 * The visible text is short and the whole sentence is the accessible name, so the
 * name of the link starts with what is shown ("Atenção: 2", WCAG 2.5.3). The
 * tooltip is the `title` of the short text, which is hidden from assistive
 * technology and stretched over the whole chip: a `title` on the chip itself is read
 * as its name (a status takes no name from its content) or as its description, and
 * the sentence would be spoken twice. On the phone, the same sentence is the first line of "Mais" (`SyncStatusMenuLine`),
 * because a tooltip does not show on touch.
 */
export interface SyncStatusLabel {
  attention: boolean;
  /** One short line for the chip (on the phone it has to fit next to the brand and the theme button at 320 px). */
  short: string;
  /** The whole sentence: the accessible name and the tooltip of the chip. */
  text: string;
  tone: "attention" | "busy" | "device" | "offline" | "ok" | "plan";
}

/** The changes still on the device that the server has not accepted (waiting or being sent). */
export function waitingChanges(snapshot: RuntimeSnapshot): number {
  return snapshot.counts.pending + snapshot.counts.sending;
}

/**
 * The server waits for the legal acceptance: nothing was refused or lost, the send is only paused. The short
 * chip stays "Envio pausado"; the sentence (menu line and tooltip) keeps the count of what needs attention.
 */
function pausedForAcceptance(
  waiting: number,
  rejected: number
): SyncStatusLabel {
  const parts = ["Envio pausado até o aceite dos termos"];
  if (waiting > 0) {
    parts.push(
      countText(waiting, "alteração guardada", "alterações guardadas")
    );
  }
  if (rejected > 0) {
    parts.push(`${countText(rejected, "precisa", "precisam")} de atenção`);
  }
  return {
    attention: false,
    short: "Envio pausado",
    text: parts.join(" · "),
    tone: "offline",
  };
}

/** Offline is not ready on this device: the access expired, offline is unavailable or it is still preparing. */
function notReadyLabel(snapshot: RuntimeSnapshot): SyncStatusLabel {
  if (snapshot.phase === "expired") {
    return {
      attention: false,
      // with internet "Conecte-se" would ask for what the person already has
      short: snapshot.online ? "Sem acesso" : "Conecte-se",
      text: "O acesso sem conexão venceu",
      tone: "offline",
    };
  }
  if (snapshot.phase === "unavailable") {
    // a fact of the plan or of the device is not a problem to solve now: no color, unlike "Sem conexão" (the network
    // fell). Only the plan draws no line in "Mais": the device explains itself there
    const byPlan = snapshot.reason === PLAN_REFUSED_REASON;
    return {
      attention: false,
      short: "Só com conexão",
      text: byPlan
        ? RECOGNIZING_PLAN_TEXT
        : "Este aparelho só funciona com conexão",
      tone: byPlan ? "plan" : "device",
    };
  }
  return {
    attention: false,
    short: "Preparando",
    text: "Preparando o uso sem conexão…",
    tone: "busy",
  };
}

/** What the label says about the screen being open, not about the device (U-54). */
export interface SyncStatusScreen {
  /** The screen works only with a connection (it reads and saves on the server): offline it says so. */
  onlineOnly?: boolean;
}

const NEEDS_INTERNET = "esta tela precisa de conexão";

/**
 * The last sync failed: `server_busy` when the server died on it (the regime of the Free plan: nothing was refused,
 * and what waits is kept here), `sync_failed` for any other failure; null otherwise.
 */
function failedSyncLabel(
  reason: string | null,
  waiting: number
): SyncStatusLabel | null {
  if (reason === "server_busy") {
    return {
      attention: false,
      short: waiting > 0 ? `Ocupado · ${formatQuantity(waiting)}` : "Ocupado",
      text:
        waiting > 0
          ? `Envio demorado · ${countText(waiting, "alteração guardada", "alterações guardadas")} neste aparelho`
          : "Envio demorado · tentando novamente sozinho",
      tone: "offline",
    };
  }
  if (reason === "sync_failed") {
    return {
      attention: false,
      short: "Envio falhou",
      text:
        waiting > 0
          ? `Não foi possível enviar · ${countText(waiting, "alteração guardada", "alterações guardadas")}`
          : "Não foi possível sincronizar agora",
      tone: "offline",
    };
  }
  return null;
}

/**
 * What the queue holds against its limit, as a suffix of the sentence only: the short text, the tone and the
 * attention stay as they were, and the sentence still starts with the short text. The refused count too: they take a
 * slot, as the queue counts them when it refuses a new command.
 */
function limitNotice(snapshot: RuntimeSnapshot): string {
  const { pending, rejected, sending } = snapshot.counts;
  const held = pending + sending + rejected;
  if (held >= OUTBOX_MAX_PENDING) {
    return ` · limite de ${formatQuantity(OUTBOX_MAX_PENDING)} atingido`;
  }
  if (held >= OUTBOX_NEAR_LIMIT) {
    return ` · perto do limite de ${formatQuantity(OUTBOX_MAX_PENDING)} neste aparelho`;
  }
  return "";
}

export function syncStatusLabel(
  snapshot: RuntimeSnapshot,
  screen: SyncStatusScreen = {}
): SyncStatusLabel {
  const label = baseStatusLabel(snapshot, screen);
  const queueShown =
    snapshot.phase === "ready" ||
    (snapshot.legalAcceptanceRequired && snapshot.online);
  const notice = queueShown ? limitNotice(snapshot) : "";
  return notice ? { ...label, text: `${label.text}${notice}` } : label;
}

function baseStatusLabel(
  snapshot: RuntimeSnapshot,
  screen: SyncStatusScreen
): SyncStatusLabel {
  const { counts } = snapshot;
  const waiting = waitingChanges(snapshot);
  if (snapshot.legalAcceptanceRequired && snapshot.online) {
    return pausedForAcceptance(waiting, counts.rejected);
  }
  if (snapshot.phase !== "ready") {
    return notReadyLabel(snapshot);
  }
  if (counts.rejected > 0) {
    return {
      attention: true,
      short: `Atenção: ${formatQuantity(counts.rejected)}`,
      text: `Atenção: ${countText(counts.rejected, "alteração precisa", "alterações precisam")} de atenção`,
      tone: "attention",
    };
  }
  if (!snapshot.online) {
    return {
      attention: false,
      short: waiting > 0 ? `Offline · ${formatQuantity(waiting)}` : "Offline",
      text: offlineText(waiting, screen.onlineOnly === true),
      tone: "offline",
    };
  }
  const failed = failedSyncLabel(snapshot.reason, waiting);
  if (failed) {
    return failed;
  }
  if (snapshot.syncing || waiting > 0) {
    return {
      attention: false,
      short:
        waiting > 0 ? `Enviando ${formatQuantity(waiting)}` : "Atualizando",
      text:
        waiting > 0
          ? `Enviando ${countText(waiting, "alteração", "alterações")}…`
          : "Sincronizando…",
      tone: "busy",
    };
  }
  return {
    attention: false,
    short: "Sincronizado",
    text: "Tudo sincronizado",
    tone: "ok",
  };
}

/**
 * The sentence when there is no connection (U-54): "Sem conexão", and how much waits on the device and
 * what happens to it when something does. On a screen that works only online it adds that the screen
 * needs internet.
 */
function offlineText(waiting: number, onlineOnly: boolean): string {
  const kept =
    waiting > 0
      ? `${countText(waiting, "alteração guardada", "alterações guardadas")}, ${waiting === 1 ? "envia" : "enviam"} quando voltar`
      : null;
  return ["Sem conexão", kept, onlineOnly ? NEEDS_INTERNET : null]
    .filter(Boolean)
    .join(" · ");
}

const TONE_VARIANT = {
  attention: "destructive",
  busy: "outline",
  device: "outline",
  offline: "warning",
  ok: "outline",
  plan: "outline",
} as const;

const TONE_CLASS: Partial<Record<SyncStatusLabel["tone"], string>> = {
  device: "text-muted-foreground",
  plan: "text-muted-foreground",
};

/* "Só com conexão" (either cause) has no color and no icon in the chip: an icon goes with a color so that the color is
   never the only signal, this chip has none, it would not fit the header at 320 px with one, and it must not share
   the cloud of "Sem conexão" (the network fell). */
const TONE_ICON = {
  attention: TriangleAlertIcon,
  busy: RefreshCwIcon,
  device: null,
  offline: CloudOffIcon,
  ok: CheckIcon,
  plan: null,
};

/* The line at the top of "Mais" has room for the icon the chip lacks. */
const LINE_ICON = { ...TONE_ICON, device: CloudOffIcon };

/* The v5.1 chip is the Badge: synced and sending are neutral; only what asks for attention has color, and never only
   color: an icon and the text go with it. */
const CHIP =
  "sync-status relative min-w-0 max-w-full shrink justify-start overflow-visible no-underline [&>svg]:shrink-0";

export function SyncStatusView({
  screen,
  snapshot,
}: {
  screen?: SyncStatusScreen;
  snapshot: RuntimeSnapshot;
}) {
  const label = syncStatusLabel(snapshot, screen);
  const Icon = TONE_ICON[label.tone];
  const content = (
    <>
      {Icon ? <Icon aria-hidden="true" data-icon="inline-start" /> : null}
      {/* one line; the ellipsis is only the last resort, for a chip alone on a line that is still too narrow.
          The ::after stretches this span over the whole chip so the tooltip also shows over the icon, the padding and
          the border; the title cannot go on the chip, where it would become its description or name. */}
      <span
        aria-hidden="true"
        className="sync-status-short min-w-0 overflow-hidden text-ellipsis after:absolute after:inset-0 after:content-['']"
        title={label.text}
      >
        {label.short}
      </span>
      <span className="sr-only">{label.text}</span>
    </>
  );
  return label.attention ? (
    <Badge
      className={`${CHIP} touch-hit`}
      data-tone={label.tone}
      render={<a href="/attention" />}
      variant={TONE_VARIANT[label.tone]}
    >
      {content}
    </Badge>
  ) : (
    <Badge
      className={cn(CHIP, TONE_CLASS[label.tone])}
      data-tone={label.tone}
      render={<p role="status" />}
      variant={TONE_VARIANT[label.tone]}
    >
      {content}
    </Badge>
  );
}

const LINE_TONE_CLASS: Record<SyncStatusLabel["tone"], string> = {
  attention: "bg-destructive/10 text-destructive",
  busy: "bg-muted text-foreground",
  device: "bg-muted text-muted-foreground",
  offline: "bg-warning/10 text-warning",
  ok: "bg-muted text-foreground",
  plan: "bg-muted text-muted-foreground",
};

/**
 * The whole sentence of the state as the first line of "Mais", on the phone (a `title` does not show on touch;
 * on the desktop the sentence is the `title` of the short text of the chip). Hidden from assistive technology: the chip already
 * says the same thing. A fact of the plan draws no line: it never lights the sheet, and the plan card at its foot
 * already says what the Pro brings.
 */
export function SyncStatusMenuLineView({
  screen,
  snapshot,
}: {
  screen?: SyncStatusScreen;
  snapshot: RuntimeSnapshot;
}) {
  const label = syncStatusLabel(snapshot, screen);
  const Icon = LINE_ICON[label.tone];
  if (label.tone === "plan" || !Icon) {
    return null;
  }
  return (
    <p
      aria-hidden="true"
      className={`sync-status-menu-line m-0 flex items-center gap-2 rounded-md px-3 py-2 font-medium text-sm [overflow-wrap:anywhere] [&>svg]:size-4 [&>svg]:shrink-0 ${LINE_TONE_CLASS[label.tone]}`}
      data-tone={label.tone}
    >
      <Icon />
      {label.text}
    </p>
  );
}

export function SyncStatusMenuLine(screen: SyncStatusScreen) {
  const snapshot = useRuntimeSnapshot();
  return snapshot ? (
    <SyncStatusMenuLineView screen={screen} snapshot={snapshot} />
  ) : null;
}

/** The header chip; renders nothing when the offline runtime is not enabled. */
export function SyncStatus(screen: SyncStatusScreen) {
  const snapshot = useRuntimeSnapshot();
  return snapshot ? (
    <SyncStatusView screen={screen} snapshot={snapshot} />
  ) : null;
}
