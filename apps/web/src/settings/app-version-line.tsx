import {
  type ReactNode,
  type RefObject,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { useFocusTitleWhenGone } from "@/lib/use-focus-title-when-gone";
import { cn } from "@/lib/utils";
import { calendarDayInTimezone, clockPartsInTimezone } from "../lib/dates";
import { readPageBuild } from "../pwa/page-build";
import { getUpdateStore } from "../pwa/runtime";
import { NO_PENDING_WORK } from "../pwa/update-model";
import type { UpdateSnapshot, UpdateStore } from "../pwa/update-store";
import { TextLink } from "@/ui/text-link";
import { SUPPORT_CLASS } from "@/ui/title-class";

/**
 * The only place that speaks of the version (ADR 0041): the build swaps by itself and says
 * nothing, so whoever looks for it (or the support asking "que versão aparece aí?") finds it at the foot of
 * Configurações, with the new build that waits and what it waits for. No button and no colour of a notice.
 */
const PUBLISHED_ZONE = "America/Sao_Paulo";
/**
 * "Versão de 28/10, 14:30 · atualizado em 29/10": the day and the time of the publication in São Paulo and when it
 * went in on this device. A build that carries no time is named by the start of its id, visible on the line because
 * Ajuda asks the person to note the version and a touch screen has no hover ("Versão a1b2c3 · atualizado em 29/10");
 * the page itself tells its build before any worker controls it, so with no date of entry either it is the code alone
 * ("Versão a1b2c3"). The code is also in `versionTitle` for the dated line. Null when the page has no build.
 */
export function versionText(current: UpdateSnapshot["current"]): string | null {
  if (!current) {
    return null;
  }
  const activated =
    current.activatedAt === null
      ? null
      : clockPartsInTimezone(new Date(current.activatedAt), null).date.slice(
          0,
          5
        );
  if (current.publishedAt === null) {
    return activated === null
      ? `Versão ${shortBuildId(current.id)}`
      : `Versão ${shortBuildId(current.id)} · atualizado em ${activated}`;
  }
  const published = publishedText(new Date(current.publishedAt));
  return activated === null
    ? `Versão ${published}`
    : `Versão ${published} · atualizado em ${activated}`;
}

function publishedText(published: Date): string {
  const [, month, day] = calendarDayInTimezone(published, PUBLISHED_ZONE).split(
    "-"
  );
  return `de ${day}/${month}, ${clockPartsInTimezone(published, PUBLISHED_ZONE).time}`;
}

const BUILD_ID_LENGTH = 6;

function shortBuildId(id: string): string {
  return id.slice(0, BUILD_ID_LENGTH);
}

/** The start of the build id for the dated line; the line named by the code already shows it. */
function versionTitle(current: UpdateSnapshot["current"]): string | undefined {
  if (!current || current.publishedAt === null) {
    return undefined;
  }
  return `Código ${shortBuildId(current.id)}`;
}

/** The page body the focus falls back to, looked up when needed: it belongs to the shell, not to this line. */
const PAGE_CONTENT: RefObject<HTMLElement | null> = {
  get current() {
    return document.getElementById("conteudo");
  },
  set current(_) {
    // read-only: the element is the shell's
  },
};

const VERSION_UNKNOWN_TEXT = "Versão não identificada";

function VersionBox({ children }: { children: ReactNode }) {
  return (
    <div className={cn("mt-10 grid gap-1", SUPPORT_CLASS)} id="versao-do-app">
      {children}
    </div>
  );
}

/**
 * The line always exists, because Ajuda links to it ("Ver a versão"): with no version to tell it says so. While the
 * page still reads its build (`reading`) the words are there but not seen, so the line neither claims an unknown
 * version that is about to appear nor moves when it does.
 */
export function AppVersionLineView({
  reading = false,
  snapshot,
}: {
  reading?: boolean;
  snapshot: UpdateSnapshot;
}) {
  const version = versionText(snapshot.current);
  const waiting = snapshot.pending !== null;
  const unread = reading && snapshot.current === null;
  const refusedHold = waiting && snapshot.work.rejected > 0;
  const focus = useFocusTitleWhenGone<HTMLElement>(refusedHold, PAGE_CONTENT);
  return (
    <VersionBox>
      <p
        aria-hidden={unread ? true : undefined}
        className={cn("m-0", unread && "invisible")}
        title={versionTitle(snapshot.current)}
      >
        {version ?? VERSION_UNKNOWN_TEXT}
      </p>
      {refusedHold ? (
        <p className="m-0">
          Nova versão pronta. Entra depois que as pendências forem resolvidas.{" "}
          <TextLink
            inline
            href="/attention"
            onBlur={focus.onBlur}
            onFocus={focus.onFocus}
          >
            Ver Pendências
          </TextLink>
        </p>
      ) : null}
      {waiting && snapshot.work.rejected === 0 ? (
        <p className="m-0">
          Nova versão pronta. Entra sozinha quando você fechar o app ou deixá-lo
          parado um tempo.
        </p>
      ) : null}
    </VersionBox>
  );
}

const READ_QUEUE_EVERY_MS = 15_000;
/** How long the page is given to read its build before the line says it could not. */
const READ_BUILD_FOR_MS = 3000;

function useElapsed(ms: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setElapsed(true), ms);
    return () => clearTimeout(timer);
  }, [ms]);
  return elapsed;
}

function ConnectedVersionLine({ store }: { store: UpdateStore }) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const waiting = snapshot.pending !== null;
  // while a build waits, the line says whether refused records hold it: the queue is read again now and then
  useEffect(() => {
    if (!waiting) {
      return;
    }
    store.refreshWork().catch(() => undefined);
    const timer = setInterval(() => {
      store.refreshWork().catch(() => undefined);
    }, READ_QUEUE_EVERY_MS);
    return () => clearInterval(timer);
  }, [store, waiting]);
  const reading = !useElapsed(READ_BUILD_FOR_MS);
  return <AppVersionLineView reading={reading} snapshot={snapshot} />;
}

/**
 * The line of this page's update store; where there is no service worker, the version the page was built with, and
 * only where the page has no build either, the line that says the version is unknown.
 */
export function AppVersionLine() {
  const store = getUpdateStore();
  if (store) {
    return <ConnectedVersionLine store={store} />;
  }
  return (
    <AppVersionLineView
      snapshot={{
        current: readPageBuild(),
        pending: null,
        swapping: false,
        work: NO_PENDING_WORK,
      }}
    />
  );
}
