import type { DeviceReadModel } from "@polaris/contracts";
import {
  type ComponentProps,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { Button } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { HelpTip } from "@/ui/help-tip";
import { LinkButton } from "@/ui/link-button";
import { ListBlock } from "@/ui/list-block";
import { LoadingBlock } from "@/ui/loading-block";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { ResultAlert } from "@/ui/result-notice";
import { StatusLine } from "@/ui/status-line";
import { tabHref } from "../../app-shell/navigation-model";
import { ScreenTitle, TitleLine } from "../../app-shell/screen-title";
import { REGISTRY_LIST_WIDTH } from "../../catalog/screen-parts";
import { orpcClient } from "../../lib/orpc";
import { readWithRetry } from "../../lib/read-with-retry";
import { SIGN_IN_AGAIN_BUTTON } from "../../lib/session-ended-text";
import { signInPath } from "../../lib/sign-in-path";
import { useFocusTitleWhenGone } from "../../lib/use-focus-title-when-gone";
import { useNow } from "../../lib/use-now";
import { loadAuthMethods } from "../../sign-in/sign-in-model";
import { DEVICES_HEADING_ID, DeviceItem } from "./device-item";
import {
  type DeviceRow,
  deviceRows,
  devicesLoadError,
  EMPTY_SUPPORT,
  EMPTY_TITLE,
  LOADING_TEXT,
  listUpdatePromise,
  OFFLINE_TEXT,
  RECOGNIZING_PATIENCE_MS,
  type Recognition,
  recognitionState,
  recognitionText,
  revokedMessage,
  revokeFailure,
  SESSION_ENDED_PANEL,
  SESSION_GONE_LIST_TEXT,
  SESSION_GONE_LOAD_PANEL,
  type SignInAgainPanel,
  signInAgainPanel,
} from "./devices-model";
import { forgetSessionCaches } from "./leave-browser";
import { useLogout } from "./logout-control";
import { BlockedPanel, useKeepFocusOnSignOut } from "./logout-panel";
import type { RuntimeSnapshot } from "./offline-runtime";
import { useOfflineRuntime, useRuntimeSnapshot } from "./runtime-context";
import {
  markSessionEndedHere,
  markSessionOver,
  useSessionEndedHere,
} from "./session-ended";
import { leaveSessionOver } from "./session-over";

const DEVICES_PATH = tabHref("account", "aparelhos");
/** How often "hoje" and "ontem" are recomputed while the screen stays open. */
const CLOCK_TICK_MS = 60_000;
/** The lines of the screen that say why the buttons of the rows are off. */
const OFFLINE_NOTICE_ID = "devices-offline";
const RECOGNITION_ID = "devices-recognizing";
const SESSION_GONE_ID = "devices-session-gone";
/** A live but old login: "Sair" with the reason `recente`, then back to this screen. */
const DEVICES_SIGN_IN_AGAIN = signInPath({
  reason: "recente",
  returnTo: DEVICES_PATH,
});

/**
 * "Trocar senha" lives under the devices, in a "Segurança" section of its own, as an outline button with the
 * 44 px touch area (UX review of the P9: a text link in a paragraph was a 26 px target nobody found). Only with
 * the password on (ADR 0100, AC-46).
 */
function SecuritySection() {
  const [passwordOn, setPasswordOn] = useState(false);
  useEffect(() => {
    let current = true;
    loadAuthMethods()
      .then((methods) => {
        if (current) {
          setPasswordOn(methods?.emailPassword === true);
        }
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, []);
  return passwordOn ? (
    <Block
      aria-labelledby="device-security-title"
      className={REGISTRY_LIST_WIDTH}
    >
      <BlockHeader id="device-security-title" title="Segurança" />
      <BlockPanel>
        <LinkButton
          className="self-start max-md:w-full"
          href={tabHref("account", "senha")}
          variant="outline"
        >
          Trocar senha
        </LinkButton>
      </BlockPanel>
    </Block>
  ) : null;
}

interface SignInAgainProps {
  onDismiss: () => void;
  panel: SignInAgainPanel;
}

/** The revocation did not happen because the login is old or gone: the way back is to sign in. */
function SignInAgain({ onDismiss, panel }: SignInAgainProps) {
  const runtime = useOfflineRuntime();
  const { logout, signOutRef } = useKeepFocusOnSignOut(
    useLogout(DEVICES_SIGN_IN_AGAIN)
  );
  // a live but old session goes through "Sair" (the queue is protected first);
  // a dead one cannot sign out, and the queue stays where it is
  const handleSignIn = useCallback(() => {
    if (panel.kind === "session_gone") {
      leaveSessionOver(runtime, DEVICES_PATH);
    } else {
      logout.start();
    }
  }, [logout, panel.kind, runtime]);
  return (
    <>
      <Block
        className={REGISTRY_LIST_WIDTH}
        role="alert"
        title={panel.title}
        variant="plain"
      >
        <p>{panel.body}</p>
        {logout.message ? (
          <ResultAlert announce={false} tone="error">
            {logout.message}
          </ResultAlert>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Button
            disabled={logout.busy}
            onClick={handleSignIn}
            ref={signOutRef}
            type="button"
          >
            {SIGN_IN_AGAIN_BUTTON}
          </Button>
          {panel.kind === "session_old" ? (
            <Button
              disabled={logout.busy}
              onClick={onDismiss}
              type="button"
              variant="outline"
            >
              Agora não
            </Button>
          ) : null}
        </div>
      </Block>
      <BlockedPanel logout={logout} />
    </>
  );
}

/** This browser's session ended with the revoked device: stays until the person acts. */
function BrowserLeft({ keptWork }: { keptWork: boolean }) {
  const runtime = useOfflineRuntime();
  const handleSignIn = useCallback(
    () => leaveSessionOver(runtime, DEVICES_PATH),
    [runtime]
  );
  return (
    <Block
      className={REGISTRY_LIST_WIDTH}
      role="alert"
      title={SESSION_ENDED_PANEL.title}
      variant="plain"
    >
      <p>{SESSION_ENDED_PANEL.body}</p>
      {keptWork ? <p>{SESSION_ENDED_PANEL.keptWork}</p> : null}
      <div className="flex flex-wrap gap-3">
        <Button onClick={handleSignIn} type="button">
          {SIGN_IN_AGAIN_BUTTON}
        </Button>
      </div>
    </Block>
  );
}

interface RecognitionView {
  state: Recognition;
  text: string;
}

/**
 * Whether the screen is still waiting to know which row is this browser (null when it
 * does not need to). It gives up when the runtime says it is unavailable, or after a while.
 */
function useRecognition(
  online: boolean,
  knowsThisDevice: boolean,
  sessionOver: boolean,
  snapshot: RuntimeSnapshot | null
): RecognitionView | null {
  const [slow, setSlow] = useState(false);
  const waiting = online && !knowsThisDevice && !sessionOver;
  useEffect(() => {
    setSlow(false);
    if (!waiting) {
      return;
    }
    const timer = setTimeout(() => setSlow(true), RECOGNIZING_PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  if (!waiting) {
    return null;
  }
  const phase = snapshot?.phase ?? null;
  const reason = snapshot?.reason ?? null;
  const state = recognitionState(slow, phase, reason);
  return { state, text: recognitionText(state, phase, reason) };
}

function RecognitionLine({ view }: { view: RecognitionView }) {
  if (view.state === "waiting") {
    return <StatusLine id={RECOGNITION_ID}>{view.text}</StatusLine>;
  }
  return (
    <ResultAlert
      className={REGISTRY_LIST_WIDTH}
      id={RECOGNITION_ID}
      tone="warning"
    >
      {view.text}
    </ResultAlert>
  );
}

interface ListSectionProps {
  actionError: string | null;
  busy: boolean;
  /** The id of the row whose confirmation is open. */
  confirming: string | null;
  devices: DeviceReadModel[] | null;
  endOtherSessions: boolean;
  loadFailed: string | null;
  loading: boolean;
  notice: string | null;
  /** The buttons are off: no connection, or this browser's device is not known yet. */
  offline: boolean;
  onAsk: (id: string) => void;
  onCancel: () => void;
  onChoose: (endOtherSessions: boolean) => void;
  onDismiss: () => void;
  online: boolean;
  onRetry: () => void;
  onRevoke: (id: string) => void;
  panel: SignInAgainPanel | null;
  recognition: RecognitionView | null;
  retryFocus?: RetryFocus;
  rows: DeviceRow[];
}

type RetryFocus = Pick<
  ComponentProps<typeof ReadErrorNotice>,
  "onBlur" | "onFocus"
>;

/** Everything under the heading while this browser's session is alive: messages, then the list. */
export function ListSection({
  actionError,
  confirming,
  devices,
  loadFailed,
  loading,
  notice,
  offline,
  onDismiss,
  onRetry,
  online,
  panel,
  recognition,
  retryFocus,
  rows,
  ...shared
}: ListSectionProps) {
  const sessionGone = panel?.kind === "session_gone";
  // an unsure answer is said inside the open confirmation; if the row left the list meanwhile, it is said here
  const errorInsideRow =
    confirming !== null && rows.some((row) => row.id === confirming);
  let reasonId: string | undefined;
  if (!online) {
    reasonId = OFFLINE_NOTICE_ID;
  } else if (sessionGone) {
    reasonId = SESSION_GONE_ID;
  } else if (recognition) {
    reasonId = RECOGNITION_ID;
  }
  return (
    <>
      {panel ? <SignInAgain onDismiss={onDismiss} panel={panel} /> : null}
      {loading ? (
        <LoadingBlock className={REGISTRY_LIST_WIDTH} label={LOADING_TEXT} />
      ) : null}
      {loadFailed && online && !panel ? (
        <ReadErrorNotice
          message={loadFailed}
          onBlur={retryFocus?.onBlur}
          onFocus={retryFocus?.onFocus}
          onRetry={onRetry}
        />
      ) : null}
      {actionError && !errorInsideRow ? (
        <ResultAlert className={REGISTRY_LIST_WIDTH} tone="error">
          {actionError}
        </ResultAlert>
      ) : null}
      {notice ? (
        <ResultAlert className={REGISTRY_LIST_WIDTH} tone="success">
          {notice}
        </ResultAlert>
      ) : null}
      {devices && rows.length === 0 && !loadFailed ? (
        <EmptyState afterRead support={EMPTY_SUPPORT} title={EMPTY_TITLE} />
      ) : null}
      {devices && recognition && !sessionGone ? (
        <RecognitionLine view={recognition} />
      ) : null}
      {devices && sessionGone ? (
        <StatusLine id={SESSION_GONE_ID}>{SESSION_GONE_LIST_TEXT}</StatusLine>
      ) : null}
      {devices && rows.length > 0 ? (
        <ListBlock
          className={REGISTRY_LIST_WIDTH}
          state="rows"
          title="Aparelhos desta conta"
        >
          {rows.map((row) => (
            <DeviceItem
              actionError={confirming === row.id ? actionError : null}
              confirming={confirming === row.id}
              key={row.id}
              offline={offline || sessionGone}
              online={online}
              reasonId={reasonId}
              row={row}
              sessionGone={sessionGone}
              {...shared}
            />
          ))}
        </ListBlock>
      ) : null}
    </>
  );
}

/** Lists the user's devices and lets them revoke one (lost phone). Needs a connection. */
export function DevicesPage() {
  const runtime = useOfflineRuntime();
  const snapshot = useRuntimeSnapshot();
  const endedHere = useSessionEndedHere();
  const now = useNow(CLOCK_TICK_MS);
  const [devices, setDevices] = useState<DeviceReadModel[] | null>(null);
  const [loadFailed, setLoadFailed] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [panel, setPanel] = useState<SignInAgainPanel | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [endOtherSessions, setEndOtherSessions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reloadVersion, setReloadVersion] = useState(0);
  const promisedUpdate = useRef<{ full: string; unread: string } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [focusTick, setFocusTick] = useState(0);
  const currentDeviceId = runtime?.context()?.deviceId ?? null;
  const online = snapshot?.online ?? true;
  // without the runtime we cannot tell which row is this browser: offer no action at all
  const knowsThisDevice = currentDeviceId !== null;
  const sessionOver = endedHere !== null;
  const recognition = useRecognition(
    online,
    knowsThisDevice,
    sessionOver,
    snapshot
  );
  const retryFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    loadFailed !== null && online && panel === null && endedHere === null
  );
  const retryTitle = retryFocus.title;
  const titleRef = useCallback(
    (node: HTMLHeadingElement | null) => {
      headingRef.current = node;
      retryTitle.current = node;
    },
    [retryTitle]
  );
  // the server says the session is over: forget the caches it left here now (the runtime
  // drops the lease and the collections when it sees the refusal, or when the person leaves)
  const handleSessionOver = useCallback(() => {
    markSessionOver();
    forgetSessionCaches();
  }, []);

  useEffect(() => {
    // the promise belongs to the first read that finishes while still wanted, so a retry that
    // overtakes the one a refusal asked for carries it on
    const asked = promisedUpdate.current;
    if (sessionOver) {
      promisedUpdate.current = null;
      return; // the session is gone: the list would only come back as a refusal
    }
    const settle = () => {
      if (promisedUpdate.current === asked) {
        promisedUpdate.current = null;
      }
    };
    let current = true;
    // reloadVersion re-reads the list after a revocation or a retry
    readWithRetry((signal) => orpcClient.device.list(undefined, { signal }), {
      isCurrent: () => current,
    })
      .then(({ devices: found }) => {
        if (current && reloadVersion >= 0) {
          setDevices(found);
          setLoadFailed(null);
          settle();
        }
      })
      .catch((cause: unknown) => {
        if (!current) {
          return;
        }
        const refusal = signInAgainPanel(cause);
        if (refusal) {
          setPanel(
            refusal.kind === "session_gone" ? SESSION_GONE_LOAD_PANEL : refusal
          );
          if (refusal.kind === "session_gone") {
            handleSessionOver();
          }
        }
        setLoadFailed(devicesLoadError(cause));
        settle();
        if (asked) {
          // only the message that made the promise is taken back: another one stays
          setActionError((shown) =>
            shown === asked.full ? asked.unread : shown
          );
        }
      });
    return () => {
      current = false;
    };
  }, [handleSessionOver, reloadVersion, sessionOver]);

  // a read that worked and no longer lists the device under confirmation (gone or revoked): forget the choice
  useEffect(() => {
    if (
      confirming !== null &&
      devices !== null &&
      !devices.some(
        (device) => device.id === confirming && device.revokedAt === null
      )
    ) {
      setConfirming(null);
      setEndOtherSessions(false);
    }
  }, [confirming, devices]);

  // the connection is back after a failed read: read again without asking
  const wasOnline = useRef(online);
  const hadLoadError = useRef(false);
  hadLoadError.current = loadFailed !== null;
  useEffect(() => {
    if (online && !wasOnline.current && hadLoadError.current) {
      setReloadVersion((version) => version + 1);
    }
    wasOnline.current = online;
  }, [online]);

  // after the render that removed the confirmation, so the focus is not lost to the body
  useEffect(() => {
    if (focusTick > 0) {
      headingRef.current?.focus();
    }
  }, [focusTick]);

  const handleRevoke = useCallback(
    async (id: string) => {
      setBusy(true);
      setActionError(null);
      setNotice(null);
      setPanel(null);
      promisedUpdate.current = null;
      let reload = true;
      let closed = true;
      try {
        const result = await orpcClient.device.revoke({
          deviceId: id,
          endOtherSessions,
        });
        if (result.endedCurrentSession) {
          const counts = runtime?.getSnapshot().counts;
          markSessionEndedHere({
            keptWork:
              counts !== undefined &&
              counts.pending + counts.rejected + counts.sending > 0,
          });
          reload = false;
          handleSessionOver();
        } else {
          setNotice(
            revokedMessage({
              grants: result.revokedGrantIds.length,
              sessions: result.endedSessionCount,
            })
          );
        }
        setConfirming(null);
      } catch (cause) {
        const failure = revokeFailure(cause);
        if (failure.kind === "sign_in_again") {
          setPanel(failure.panel);
          setConfirming(null);
          reload = false;
          if (failure.panel.kind === "session_gone") {
            handleSessionOver();
          }
        } else {
          setActionError(failure.text);
          promisedUpdate.current = listUpdatePromise(failure.text);
          if (failure.uncertain) {
            closed = false;
          } else {
            setConfirming(null);
          }
        }
      } finally {
        setBusy(false);
        // the confirmation that held the focus is gone: keep the place for keyboard and screen reader
        if (closed) {
          setFocusTick((tick) => tick + 1);
        }
        if (reload) {
          setReloadVersion((version) => version + 1);
        }
      }
    },
    [endOtherSessions, handleSessionOver, runtime]
  );
  const handleRevokeEvent = useCallback(
    (id: string) => {
      handleRevoke(id).catch(() => undefined);
    },
    [handleRevoke]
  );
  const handleAsk = useCallback((id: string) => {
    setEndOtherSessions(false);
    setActionError(null);
    setConfirming(id);
  }, []);
  const handleCancel = useCallback(() => {
    setActionError(null);
    setEndOtherSessions(false);
    setConfirming(null);
  }, []);
  const handleRetry = useCallback(() => {
    setLoadFailed(null);
    setDevices(null);
    setReloadVersion((version) => version + 1);
  }, []);
  const handleDismiss = useCallback(() => setPanel(null), []);

  const rows = devices ? deviceRows(devices, currentDeviceId, now) : [];
  const loading = devices === null && loadFailed === null && !sessionOver;
  return (
    <div className="grid gap-4">
      <header className="grid gap-1">
        <TitleLine>
          <ScreenTitle
            help={
              <HelpTip about="Aparelhos">
                Os aparelhos em que você usa o Polaris sem conexão. Se perdeu
                um, revogue: ele perde o acesso e o Polaris não aceita mais o
                que ele enviar.
              </HelpTip>
            }
            id={DEVICES_HEADING_ID}
            ref={titleRef}
            tabIndex={-1}
          >
            Aparelhos
          </ScreenTitle>
        </TitleLine>
      </header>
      {online ? null : (
        <ResultAlert
          className={REGISTRY_LIST_WIDTH}
          id={OFFLINE_NOTICE_ID}
          tone="offline"
        >
          {OFFLINE_TEXT}
        </ResultAlert>
      )}
      {endedHere ? (
        <BrowserLeft keptWork={endedHere.keptWork} />
      ) : (
        <>
          <ListSection
            actionError={actionError}
            busy={busy}
            confirming={confirming}
            devices={devices}
            endOtherSessions={endOtherSessions}
            loadFailed={loadFailed}
            loading={loading}
            notice={notice}
            offline={!(online && knowsThisDevice)}
            onAsk={handleAsk}
            onCancel={handleCancel}
            onChoose={setEndOtherSessions}
            onDismiss={handleDismiss}
            online={online}
            onRetry={handleRetry}
            onRevoke={handleRevokeEvent}
            panel={panel}
            recognition={recognition}
            retryFocus={retryFocus}
            rows={rows}
          />
          <SecuritySection />
        </>
      )}
    </div>
  );
}
