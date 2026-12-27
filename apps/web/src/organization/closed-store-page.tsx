import { LEGAL_PATHS } from "@polaris/domain/legal/legal-documents";
import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/ui/alert";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { Button, WRAPPING_LABEL_CLASS } from "@/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { LinkButton } from "@/ui/link-button";
import { LoadingBlock } from "@/ui/loading-block";
import { Brand } from "@/ui/logo";
import { NewTabHint } from "@/ui/new-tab-hint";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { ResultAlert } from "@/ui/result-notice";
import { TextLink } from "@/ui/text-link";
import { H1_CLASS } from "@/ui/title-class";
import { documentTitle } from "../app-shell/navigation-model";
import {
  type DataExportCalls,
  DataExportCards,
} from "../data-export/data-export-cards";
import { listRefusal, requestRefusal } from "../data-export/data-export-model";
import { useConnectionOnline } from "../lib/browser-connection";
import {
  closedStorePath,
  closedStoreQuery,
  NEW_STORE_PATH,
  REOPENED_PATH,
} from "../lib/closed-store-path";
import {
  browserStorage,
  writePreferredOrganizationId,
} from "../lib/current-organization-model";
import { focusIsLost, focusLater } from "../lib/focus";
import { legalAcceptancePath } from "../lib/legal-acceptance";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import { signInPath } from "../lib/sign-in-path";
import { OFFLINE_RUNTIME_ENABLED } from "../offline/runtime/enabled";
import { LogoutControl } from "../offline/runtime/logout-control";
import { IdleRuntimeProvider } from "../offline/runtime/runtime-provider";
import { ClosedQueueSection } from "./closed-queue-section";
import {
  OFFLINE_ID,
  offlineOff,
  RefreshFailedNotice,
  refreshButtonProps,
} from "./closed-refresh-notice";
import {
  type ClosedStore,
  closedExportFileHref,
  closedRequestRefusal,
  closedStoreExports,
  copyClosedText,
  copyRequestOpen,
  focusTitleAfterRetry,
  justClosedText,
  loadAfterFailure,
  loadWhenReading,
  NEW_STORE_LINK,
  type NotRecoverableOutcome,
  notRecoverableOutcome,
  PANEL_BACK_HOME,
  PANEL_CHOOSE_TEXT,
  PANEL_LOADING_TEXT,
  PANEL_NOT_FOUND_TEXT,
  PANEL_OFFLINE_TEXT,
  PANEL_REFRESHING,
  type PanelLoad,
  panelDates,
  panelLoadFailedText,
  panelLoadFailure,
  panelTitle,
  phaseLines,
  REFRESH_STATUS_BUTTON,
  RENEWAL_TERM,
  renewalText,
  SEE_COPY_LINK,
  STATUS_TITLE,
  UNDO_BACK,
  UNDO_BUTTON,
  UNDO_CONFIRM,
  UNDO_EFFECTS_TEXT,
  UNDO_SENDING,
  UNDO_TITLE,
  type UndoFailure,
  undoFailure,
  undoOpen,
  undoOutcomeUnknown,
} from "./closed-store-model";
import {
  rememberClosedStore,
  rememberClosedStores,
} from "./closed-stores-memory";

const PAGE_TITLE = "Loja encerrada";
const COPY_SECTION_ID = "copia-dos-dados";
const TITLE_ID = "titulo-do-painel";
const STATUS_TITLE_ID = "situacao-da-loja";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** `setTimeout` takes no longer delay: a later end of the window is caught by the next read. */
const MAX_TIMER_MS = 2_147_483_647;

const IGNORE_REFUSAL = () => undefined;

/**
 * `id` is the store whose undo is in doubt; `refusedId` the store whose refusal notice is on the page (doubtful or not);
 * `births` counts each refused undo that stays on the page, to tell a read that started before it.
 */
interface UndoDoubt {
  births: number;
  id: string | null;
  refusedId: string | null;
}

/** The reread that confirms a phase after a refusal is one call: a failed read there says nothing, and a repeat would only delay the answer. */
const NO_RETRY: StoreReadOptions = { mayRetry: () => false };

interface StoreReadOptions {
  isCurrent?: () => boolean;
  mayRetry?: () => boolean;
}

/** Each read also refreshes what the Início of an active store remembers of the closed ones (no read of its own). */
async function readStores(
  storeId: string | null,
  options: StoreReadOptions
): Promise<ClosedStore[]> {
  if (storeId !== null && UUID.test(storeId)) {
    const { organization } = await readWithRetry(
      (signal) =>
        orpcClient.organization.closedStatus(
          { organizationId: storeId },
          { signal }
        ),
      options
    );
    rememberClosedStore(browserStorage(), storeId, organization);
    return organization ? [organization] : [];
  }
  const { organizations } = await readWithRetry(
    (signal) => orpcClient.organization.listClosed(undefined, { signal }),
    options
  );
  rememberClosedStores(browserStorage(), organizations);
  return organizations;
}

/**
 * Read when the panel opens and on Atualizar only: no timer and no read on focus (the Workers Free plan counts each
 * call, AC-14).
 */
function useClosedStores(storeId: string | null, doubt: RefObject<UndoDoubt>) {
  const [load, setLoad] = useState<PanelLoad>({ status: "loading" });
  const [round, setRound] = useState(0);
  const [reading, setReading] = useState(false);

  useEffect(() => {
    let current = true;
    setLoad((previous) => loadWhenReading(previous, round));
    setReading(round > 0);
    const birthsAtStart = doubt.current.births;
    readStores(storeId, { isCurrent: () => current })
      .then((stores) => {
        if (!current) {
          return;
        }
        const doubtful = doubt.current.id;
        const hasDoubtful =
          doubtful !== null && stores.some(({ id }) => id === doubtful);
        const { refusedId } = doubt.current;
        // an answer from before the undo still lists the store: it says nothing of the undo, and swapping the store object would drop the notice
        if (
          doubt.current.births !== birthsAtStart &&
          refusedId !== null &&
          stores.some(({ id }) => id === refusedId)
        ) {
          setReading(false);
          return;
        }
        doubt.current.id = null;
        doubt.current.refusedId = null;
        if (doubtful !== null && !hasDoubtful) {
          setLoad({ status: "loading" });
          setReading(false);
          leaveForReopened(doubtful);
          return;
        }
        setLoad({ refreshFailed: false, status: "loaded", stores });
        setReading(false);
      })
      .catch((error: unknown) => {
        if (current) {
          setLoad((previous) =>
            loadAfterFailure(previous, panelLoadFailure(error))
          );
          setReading(false);
        }
      });
    return () => {
      current = false;
    };
  }, [round, storeId, doubt]);

  const reload = useCallback(() => setRound((value) => value + 1), []);
  return { load, reading, reload };
}

function useNowUntil(first: number, second: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const current = Date.now();
    const next = Math.min(
      ...[first, second].filter((at) => at > current),
      Number.POSITIVE_INFINITY
    );
    const wait = next - current;
    if (wait > MAX_TIMER_MS) {
      return;
    }
    const timer = window.setTimeout(() => setNow(Date.now()), wait);
    return () => window.clearTimeout(timer);
  }, [first, second, now]);
  return Math.max(now, Date.now());
}

interface UndoWindowSeen {
  dialog: boolean;
  open: boolean;
  store: ClosedStore;
}

/**
 * When the undo window ends on screen, the Desfazer button leaves the page and the confirmation closes: whoever was
 * on either is left on the page itself. The title takes the focus when it is lost then; a control that still holds it
 * keeps it, and an undo already sent changes nothing here.
 */
function useFocusAtUndoWindowEnd(
  store: ClosedStore,
  now: number,
  dialog: boolean,
  pending: boolean
): () => void {
  const open = undoOpen(store, now);
  const seen = useRef<UndoWindowSeen>({ dialog, open, store });
  const waitingForDialog = useRef<boolean>(false);
  useEffect(() => {
    const before = seen.current;
    seen.current = { dialog, open, store };
    if (!before.open || open || before.store.id !== store.id || pending) {
      return;
    }
    if (before.dialog) {
      waitingForDialog.current = true;
      return;
    }
    focusLater(focusTitleIfLost);
  }, [dialog, open, pending, store]);
  return useCallback(() => {
    if (waitingForDialog.current) {
      waitingForDialog.current = false;
      focusLater(focusTitleIfLost);
    }
  }, []);
}

function focusTitleIfLost() {
  if (focusIsLost()) {
    document.getElementById(TITLE_ID)?.focus({ preventScroll: true });
  }
}

function PanelDates({ now, store }: { now: number; store: ClosedStore }) {
  return (
    <dl className="m-0 grid gap-3 sm:grid-cols-[13rem_1fr] sm:gap-x-6">
      {panelDates(store, now).map((date) => (
        <div className="contents" key={date.term}>
          <dt className="text-muted-foreground">{date.term}</dt>
          <dd className="m-0 -mt-2 sm:mt-0">
            <span className="font-medium">{date.value}</span>
            {date.left ? (
              <span className="whitespace-nowrap text-muted-foreground">
                {" "}
                · {date.left}
              </span>
            ) : null}
          </dd>
        </div>
      ))}
      <dt className="text-muted-foreground">{RENEWAL_TERM}</dt>
      <dd className="m-0 -mt-2 text-pretty sm:mt-0">
        {renewalText(store.renewal)}
      </dd>
    </dl>
  );
}

interface StatusCardProps {
  now: number;
  online: boolean;
  onRefresh: () => void;
  onUndo: () => void;
  reading: boolean;
  store: ClosedStore;
}

export function StatusCard({
  now,
  online,
  onRefresh,
  onUndo,
  reading,
  store,
}: StatusCardProps) {
  const undo = undoOpen(store, now);
  const handleUndo = useCallback(() => {
    if (online) {
      onUndo();
    }
  }, [online, onUndo]);
  return (
    <Block aria-labelledby={STATUS_TITLE_ID}>
      <BlockHeader id={STATUS_TITLE_ID} title={STATUS_TITLE} />
      <BlockPanel className="gap-4">
        <div className="grid gap-2">
          {phaseLines(store, now).map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        <PanelDates now={now} store={store} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-4">
          {undo ? (
            <Button
              className="max-md:w-full"
              onClick={handleUndo}
              variant="outline"
              {...offlineOff(online)}
            >
              {UNDO_BUTTON}
            </Button>
          ) : null}
          <Button
            className="max-md:w-full"
            variant="outline"
            {...refreshButtonProps(online, reading, onRefresh)}
          >
            {reading ? PANEL_REFRESHING : REFRESH_STATUS_BUTTON}
          </Button>
          {store.phase === "purged" ? null : (
            <TextLink href={`#${COPY_SECTION_ID}`}>{SEE_COPY_LINK}</TextLink>
          )}
        </div>
      </BlockPanel>
    </Block>
  );
}

function CopySection({
  now,
  online,
  store,
}: {
  now: number;
  online: boolean;
  store: ClosedStore;
}) {
  const calls = useMemo<DataExportCalls>(
    () => ({
      list: async (isCurrent) =>
        closedStoreExports(
          (
            await readWithRetry(
              (signal) =>
                orpcClient.dataExport.listClosed(
                  { organizationId: store.id },
                  { signal }
                ),
              { isCurrent }
            )
          ).exports
        ),
      listRefusal,
      request: (formats) =>
        orpcClient.dataExport.requestClosed({
          formats,
          organizationId: store.id,
        }),
      requestRefusal: (error) =>
        closedRequestRefusal(error, store) ?? requestRefusal(error),
    }),
    // an Atualizar of the panel brings a new object with the same store: the list is not read again for it
    [store.id, store.deletionDate, store.exportOpenUntil, store.timezone]
  );
  const open = copyRequestOpen(store, now);
  return (
    <section
      aria-labelledby={`${COPY_SECTION_ID}-title`}
      className="grid scroll-mt-4 gap-4"
      id={COPY_SECTION_ID}
    >
      <h2 className="text-section" id={`${COPY_SECTION_ID}-title`}>
        Cópia dos dados
      </h2>
      <DataExportCards
        calls={calls}
        fileHref={closedExportFileHref}
        online={online}
        requestClosedText={open ? null : copyClosedText(store)}
        timeZone={store.timezone}
      />
    </section>
  );
}

interface UndoDialogProps {
  onBack: () => void;
  onClosed: () => void;
  onConfirm: () => void;
  open: boolean;
  pending: boolean;
}

function UndoDialog({
  onBack,
  onClosed,
  onConfirm,
  open,
  pending,
}: UndoDialogProps) {
  const guarded = useCallback(
    (next: boolean) => {
      if (!(next || pending)) {
        onBack();
      }
    },
    [onBack, pending]
  );
  const handleOpenChangeComplete = useCallback(
    (next: boolean) => {
      if (!next) {
        onClosed();
      }
    },
    [onClosed]
  );
  return (
    <Dialog
      onOpenChange={guarded}
      onOpenChangeComplete={handleOpenChangeComplete}
      open={open}
    >
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{UNDO_TITLE}</DialogTitle>
          <DialogDescription>{UNDO_EFFECTS_TEXT}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            aria-disabled={pending || undefined}
            onClick={pending ? undefined : onBack}
            type="button"
            variant="outline"
          >
            {UNDO_BACK}
          </Button>
          <Button
            aria-disabled={pending || undefined}
            className={WRAPPING_LABEL_CLASS}
            onClick={pending ? undefined : onConfirm}
            type="button"
          >
            {pending ? UNDO_SENDING : UNDO_CONFIRM}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface UndoResult {
  from: ClosedStore;
  notice: string;
  store: ClosedStore;
}

function leaveForSession(kind: "acceptance" | "session") {
  const returnTo = `${window.location.pathname}${window.location.search}`;
  window.location.assign(
    kind === "session"
      ? signInPath({ reason: "sessao", returnTo })
      : legalAcceptancePath(returnTo)
  );
}

function leaveForReopened(storeId: string) {
  const storage = browserStorage();
  rememberClosedStore(storage, storeId, null);
  writePreferredOrganizationId(storage, storeId);
  window.location.assign(REOPENED_PATH);
}

/** One read of the store after a refusal that does not say which phase it is in; a failed read says nothing of it. */
async function rereadAfterRefusal(
  storeId: string
): Promise<ClosedStore | null | undefined | "acceptance" | "session"> {
  try {
    const [fresh] = await readStores(storeId, NO_RETRY);
    return fresh ?? null;
  } catch (error: unknown) {
    const failure = panelLoadFailure(error);
    return failure === "error" ? undefined : failure;
  }
}

async function refusedOutcome(
  failure: Extract<UndoFailure, { kind: "not_recoverable" | "said" }>,
  storeId: string
): Promise<NotRecoverableOutcome | "acceptance" | "session"> {
  if (failure.kind === "said") {
    return { kind: "said", store: null, text: failure.text };
  }
  const reread = await rereadAfterRefusal(storeId);
  return typeof reread === "string"
    ? reread
    : notRecoverableOutcome(reread, Date.now());
}

/**
 * The undo: one request however many taps, the dialog held while it is on its way, and the answer said as it is. Only
 * "recovered" says "reaberta" (on the Início it goes to). A refusal that may mean an ended window or a store already
 * reopened is told by a new read of the server (its phase and canRecover), not by the device alone.
 */
function useUndo(
  store: ClosedStore,
  onRefusal: (storeId: string, inDoubt: boolean) => void
) {
  const [dialog, setDialog] = useState(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<UndoResult | null>(null);
  const sending = useRef<boolean>(false);
  const shown = result?.from === store ? result : null;

  const confirm = useCallback(async () => {
    if (sending.current) {
      return;
    }
    sending.current = true;
    setPending(true);
    try {
      await orpcClient.organization.recoverClosure({
        organizationId: store.id,
      });
      // the button stays locked until the Início replaces the page: a second tap would be refused as "not undone"
      leaveForReopened(store.id);
    } catch (error: unknown) {
      const failure = undoFailure(error);
      if (failure.kind === "session" || failure.kind === "acceptance") {
        leaveForSession(failure.kind);
        return;
      }
      const outcome = await refusedOutcome(failure, store.id);
      if (outcome === "session" || outcome === "acceptance") {
        leaveForSession(outcome);
        return;
      }
      setResult({
        from: store,
        notice: outcome.text,
        store: outcome.store ?? store,
      });
      onRefusal(store.id, undoOutcomeUnknown(outcome.text));
      if (outcome.kind === "reopened") {
        leaveForReopened(store.id);
        return;
      }
      setDialog(false);
      sending.current = false;
      setPending(false);
    }
  }, [store, onRefusal]);

  const open = useCallback(() => {
    setResult(null);
    setDialog(true);
  }, []);
  const back = useCallback(() => setDialog(false), []);
  return {
    back,
    confirm,
    dialog,
    notice: shown?.notice ?? null,
    open,
    pending,
    store: shown?.store ?? store,
  };
}

function UndoNotice({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <Alert
      className="focus-ring"
      ref={ref}
      role="alert"
      tabIndex={-1}
      // the outcome is not known: a warning, not a refusal
      variant={undoOutcomeUnknown(text) ? "warning" : "destructive"}
    >
      {undoOutcomeUnknown(text) ? (
        <TriangleAlertIcon aria-hidden="true" />
      ) : (
        <CircleAlertIcon aria-hidden="true" />
      )}
      <AlertDescription>{text}</AlertDescription>
    </Alert>
  );
}

function PanelTitle({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <h1
      className={cn("focus-ring", H1_CLASS, className)}
      id={TITLE_ID}
      tabIndex={-1}
    >
      {children}
    </h1>
  );
}

function StorePanel({
  justClosed,
  notice,
  online,
  onRefresh,
  onRefusal,
  reading,
  store: read,
}: {
  justClosed: boolean;
  notice: ReactNode;
  online: boolean;
  onRefresh: () => void;
  onRefusal: (storeId: string, inDoubt: boolean) => void;
  reading: boolean;
  store: ClosedStore;
}) {
  const undo = useUndo(read, onRefusal);
  const { store } = undo;
  const now = useNowUntil(
    Date.parse(store.recoverUntil),
    Date.parse(store.exportOpenUntil)
  );
  // the window ends with the dialog open: it closes, unless the request is already on its way
  const dialogOpen = undo.dialog && (undo.pending || undoOpen(store, now));
  const handleDialogClosed = useFocusAtUndoWindowEnd(
    store,
    now,
    dialogOpen,
    undo.pending
  );
  return (
    <>
      <PanelTitle className="text-pretty">{panelTitle(store)}</PanelTitle>
      {justClosed ? (
        <Alert role="status">
          <AlertDescription className="text-foreground">
            {justClosedText(store)}
          </AlertDescription>
        </Alert>
      ) : null}
      {notice}
      {undo.notice ? <UndoNotice key={undo.notice} text={undo.notice} /> : null}
      <StatusCard
        now={now}
        online={online}
        onRefresh={onRefresh}
        onUndo={undo.open}
        reading={reading}
        store={store}
      />
      <UndoDialog
        onBack={undo.back}
        onClosed={handleDialogClosed}
        onConfirm={undo.confirm}
        open={dialogOpen}
        pending={undo.pending}
      />
      <ClosedQueueSection store={store} />
      {store.phase === "purged" ? null : (
        <CopySection now={now} online={online} store={store} />
      )}
    </>
  );
}

function StoreChoice({
  notice,
  stores,
}: {
  notice: ReactNode;
  stores: readonly ClosedStore[];
}) {
  return (
    <>
      <PanelTitle>{PAGE_TITLE}</PanelTitle>
      {notice}
      <p>{PANEL_CHOOSE_TEXT}</p>
      <ul className="m-0 grid list-none gap-3 p-0">
        {stores.map((store) => (
          <li key={store.id}>
            <TextLink href={closedStorePath({ storeId: store.id })}>
              {panelTitle(store)}
            </TextLink>
          </li>
        ))}
      </ul>
    </>
  );
}

export function PanelBody({
  justClosed,
  load,
  online,
  onRefresh,
  onRefusal = IGNORE_REFUSAL,
  reading,
}: {
  justClosed: boolean;
  load: PanelLoad;
  online: boolean;
  onRefresh: () => void;
  onRefusal?: (storeId: string, inDoubt: boolean) => void;
  reading: boolean;
}) {
  if (
    load.status === "loading" ||
    load.status === "session" ||
    load.status === "acceptance"
  ) {
    return (
      <>
        <PanelTitle>{PAGE_TITLE}</PanelTitle>
        <LoadingBlock label={PANEL_LOADING_TEXT} />
      </>
    );
  }
  if (load.status === "error") {
    return (
      <>
        <PanelTitle>{PAGE_TITLE}</PanelTitle>
        <ReadErrorNotice
          message={panelLoadFailedText(online)}
          onRetry={onRefresh}
        />
      </>
    );
  }
  const notice = load.refreshFailed ? (
    <RefreshFailedNotice
      online={online}
      onRefresh={onRefresh}
      reading={reading}
    />
  ) : null;
  const [only] = load.stores;
  if (!only) {
    return (
      <>
        <PanelTitle>{PAGE_TITLE}</PanelTitle>
        {notice}
        <p>{PANEL_NOT_FOUND_TEXT}</p>
        <LinkButton className="w-fit max-md:w-full" href="/" variant="outline">
          {PANEL_BACK_HOME}
        </LinkButton>
      </>
    );
  }
  if (load.stores.length > 1) {
    return <StoreChoice notice={notice} stores={load.stores} />;
  }
  return (
    <StorePanel
      justClosed={justClosed}
      notice={notice}
      online={online}
      onRefresh={onRefresh}
      onRefusal={onRefusal}
      reading={reading}
      store={only}
    />
  );
}

export function ClosedStorePage() {
  const [{ justClosed, storeId }] = useState(() =>
    closedStoreQuery(window.location.search)
  );
  const online = useConnectionOnline();
  const doubt = useRef<UndoDoubt>({
    births: 0,
    id: null,
    refusedId: null,
  });
  const { load, reading, reload } = useClosedStores(storeId, doubt);
  const handleRefusal = useCallback((id: string, inDoubt: boolean) => {
    doubt.current = {
      births: doubt.current.births + 1,
      id: inDoubt ? id : null,
      refusedId: id,
    };
  }, []);
  const shown = useRef<PanelLoad>(load);
  useEffect(() => {
    if (focusTitleAfterRetry(shown.current, load, focusIsLost())) {
      document.getElementById(TITLE_ID)?.focus({ preventScroll: true });
    }
    shown.current = load;
  }, [load]);

  useEffect(() => {
    document.title = documentTitle(PAGE_TITLE);
    if (justClosed) {
      window.history.replaceState(
        window.history.state,
        "",
        closedStorePath({ storeId: storeId ?? undefined })
      );
    }
  }, [justClosed, storeId]);

  useEffect(() => {
    const returnTo = `${window.location.pathname}${window.location.search}`;
    if (load.status === "session") {
      window.location.assign(signInPath({ reason: "sessao", returnTo }));
    }
    if (load.status === "acceptance") {
      window.location.assign(legalAcceptancePath(returnTo));
    }
  }, [load.status]);

  const handleRefresh = useCallback(() => {
    if (online) {
      reload();
    }
  }, [online, reload]);

  return (
    <div className="min-h-dvh bg-background">
      <main
        className="mx-auto grid w-full min-w-0 max-w-2xl content-start gap-4 px-(--gutter) py-8"
        id="conteudo"
      >
        <IdleRuntimeProvider>
          <Brand variant="large" />
          {online ? null : (
            <ResultAlert id={OFFLINE_ID} tone="offline">
              {PANEL_OFFLINE_TEXT}
            </ResultAlert>
          )}
          <PanelBody
            justClosed={justClosed}
            load={load}
            online={online}
            onRefresh={handleRefresh}
            onRefusal={handleRefusal}
            reading={reading}
          />
          <footer className="mt-4 grid gap-4 border-border border-t pt-4">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
              <LinkButton
                className="max-md:border-l-0 max-md:pl-0 md:-ml-3.25"
                href={NEW_STORE_PATH}
                variant="ghost"
              >
                {NEW_STORE_LINK}
              </LinkButton>
              <LogoutControl
                endsWithoutRuntime={!OFFLINE_RUNTIME_ENABLED}
                reason="saiu"
                returnTo={`${window.location.pathname}${window.location.search}`}
                variant="ghost"
              />
            </div>
            <TextLink
              className="w-fit text-support"
              href={LEGAL_PATHS.terms}
              rel="noopener noreferrer"
              target="_blank"
            >
              Termos de Uso
              <NewTabHint />
            </TextLink>
          </footer>
        </IdleRuntimeProvider>
      </main>
    </div>
  );
}
