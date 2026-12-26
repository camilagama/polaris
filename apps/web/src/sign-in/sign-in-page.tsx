import {
  type FocusEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { focusIsLost } from "@/lib/focus";
import { Button } from "@/ui/button";
import { ResultAlert } from "@/ui/result-notice";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { documentTitle } from "../app-shell/navigation-model";
import { browserStorage } from "../lib/current-organization-model";
import { parseSignInSearch } from "../lib/sign-in-path";
import { clearClosedStores } from "../organization/closed-stores-memory";
import { ConfirmEmailPanel } from "./confirm-email-page";
import { EmailSignInForm } from "./email-sign-in-form";
import {
  EntryAlert,
  EntryScreen,
  EntryStatus,
  GoogleButton,
  OrSeparator,
} from "./entry-ui";
import { useGoogleStart } from "./google-start";
import { CONFIRM_PENDING_SIGN_IN } from "./password-texts";
import {
  type AuthMethodsView,
  hasSession,
  loadAuthMethods,
  type SignInFailure,
} from "./sign-in-model";
import {
  errorText,
  GOOGLE_ERROR_HELP,
  GOOGLE_NOT_OFFERED,
  GOOGLE_RETRY,
  reasonText,
  SIGN_IN_BACK_ONLINE,
  SIGN_IN_CHECKING,
  SIGN_IN_ENTERING,
  SIGN_IN_FIRST_TIME,
  SIGN_IN_LIMIT,
  SIGN_IN_OFFLINE,
  SIGN_IN_PAGE_TITLE,
  SIGN_IN_TITLE,
  SIGN_IN_UNAVAILABLE,
} from "./sign-in-texts";

/** A lookup that takes longer than this says it is looking, instead of showing nothing. */
const SLOW_CHECK_MS = 400;

/** `entry-cut` is an entry the connection dropped on: it looks like `entering`, and a later lookup may end it. */
type Phase = "checking" | "entering" | "entry-cut" | "ready";

function isEntering(phase: Phase): boolean {
  return phase === "entering" || phase === "entry-cut";
}

/** The lookup under way goes with the connection, so nothing is being checked. */
function afterDrop(phase: Phase): Phase {
  return isEntering(phase) ? "entry-cut" : "ready";
}

/** Nothing left to wait for. A late answer never takes back an entry that is under way. */
function doneChecking(phase: Phase): Phase {
  return phase === "entering" ? phase : "ready";
}

function isOnline(): boolean {
  return navigator.onLine;
}

const failureText: Readonly<Record<SignInFailure, string>> = {
  indisponivel: SIGN_IN_UNAVAILABLE,
  limite: SIGN_IN_LIMIT,
};

/** Always mounted, so a screen reader announces the change when the connection goes or returns. */
function ConnectionNotice({
  online,
  reconnected,
}: {
  online: boolean;
  reconnected: boolean;
}) {
  return (
    // always in the tree, so the change is announced; empty, it gives back the gap of the column
    <div className="grid empty:-mb-4" role="status">
      {online ? null : (
        // the region around it is the live one: the alert itself is no second status
        <ResultAlert announce={false} tone="offline">
          {SIGN_IN_OFFLINE}
        </ResultAlert>
      )}
      {online && reconnected ? (
        <p className="text-sm">{SIGN_IN_BACK_ONLINE}</p>
      ) : null}
    </div>
  );
}

/**
 * Whoever had the focus on "Tentar novamente" keeps a place when the button is disabled by the lookup or leaves the page:
 * back on the button while the Google is still off, on "Continuar com o Google" when it came back, on the title when the
 * connection dropped. Someone who moved to another control, or never had the focus on the button, is left where they are.
 */
function useRetryFocus({
  googleOff,
  online,
  phase,
}: {
  googleOff: boolean;
  online: boolean;
  phase: Phase;
}) {
  const held = useRef<boolean>(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const googleRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!held.current) {
      return;
    }
    // during the lookup the focus has nowhere to go yet, and during the entry the button stays where it is: whoever had it
    // is still held, for a drop that takes the button away
    if (online && phase !== "ready") {
      return;
    }
    held.current = false;
    if (!focusIsLost()) {
      return;
    }
    const target = online
      ? ((googleOff
          ? retryRef.current
          : googleRef.current?.querySelector("button")) ?? null)
      : titleRef.current;
    target?.focus({ preventScroll: true });
  }, [googleOff, online, phase]);
  const onFocus = useCallback(() => {
    held.current = true;
  }, []);
  // the browser also blurs a control that is disabled or removed under the focus, and the one that has it when the window
  // loses the focus (another tab): in that blur `document.activeElement` is still the control, and none of these is the person leaving it
  const onBlur = useCallback((event: FocusEvent<HTMLButtonElement>) => {
    const target = event.currentTarget;
    if (
      target.isConnected &&
      !target.disabled &&
      document.activeElement !== target
    ) {
      held.current = false;
    }
  }, []);
  return { googleRef, onBlur, onFocus, retryRef, titleRef };
}

/** "Tentar novamente", with the Google off; `enteringId` is the "Entrando…" line, the reason it is off during the entry. */
function GoogleRetryButton({
  enteringId,
  focus,
  onClick,
  phase,
}: {
  enteringId: string;
  focus: ReturnType<typeof useRetryFocus>;
  onClick: () => void;
  phase: Phase;
}) {
  const entering = isEntering(phase);
  return (
    <Button
      aria-describedby={entering ? enteringId : undefined}
      // not `disabled`, which would drop the focus of whoever is on the button when the entry starts
      aria-disabled={entering || undefined}
      className="w-full"
      disabled={phase === "checking"}
      onBlur={focus.onBlur}
      onClick={onClick}
      onFocus={focus.onFocus}
      ref={focus.retryRef}
      size="lg"
      type="button"
      variant="outline"
    >
      {GOOGLE_RETRY}
    </Button>
  );
}

type Unverified = (unverified: {
  email: string;
  siteKey: string | null;
}) => void;

/** Whether the password form shows, and the key of its challenge. */
function passwordMethod(methods: AuthMethodsView): {
  on: boolean;
  siteKey: string | null;
} {
  return methods.emailPassword
    ? { on: true, siteKey: methods.turnstileSiteKey }
    : { on: false, siteKey: null };
}

/** "ou" and the e-mail form, under the Google button: only with the password on (AC-46). */
function PasswordSection({
  onOpenChange,
  onSignedIn,
  onUnverified,
  online,
  password,
  phase,
}: {
  onOpenChange: (open: boolean) => void;
  onSignedIn: () => void;
  onUnverified: Unverified;
  online: boolean;
  password: { on: boolean; siteKey: string | null };
  phase: Phase;
}) {
  const { siteKey } = password;
  const handleUnverified = useCallback(
    (email: string) => onUnverified({ email, siteKey }),
    [onUnverified, siteKey]
  );
  // off until the first answer, so someone who is already in never sees the form flash; a new lookup keeps the form
  // that is there, with what was typed
  if (!password.on || isEntering(phase)) {
    return null;
  }
  return (
    <>
      <OrSeparator />
      <EmailSignInForm
        disabled={!online}
        onOpenChange={onOpenChange}
        onSignedIn={onSignedIn}
        onUnverified={handleUnverified}
        siteKey={siteKey}
      />
    </>
  );
}

/**
 * `/entrar` (ADR 0100), v5.2: outside the app shell, with no organization; "Continuar com o Google" first, the
 * only ink button of the first state, and under "ou" the e-mail that opens the password. It only talks to the
 * auth server: the Google start, and a session lookup that sends someone who is already in (or just back from
 * Google) to `voltar`. No token or code is written to the browser; the e-mail only on "Esqueci a senha", for the tab.
 */
function SignInScreen({ onUnverified }: { onUnverified: Unverified }) {
  // read once: `voltar`, `motivo` and `erro` are the only things the address carries
  const [search] = useState(() => parseSignInSearch(window.location.search));
  const [online, setOnline] = useState(isOnline);
  // offline there is nothing to look up: the screen shows the button, off, with the reason
  const [phase, setPhase] = useState<Phase>(() =>
    isOnline() ? "checking" : "ready"
  );
  const [slowCheck, setSlowCheck] = useState(false);
  const [googleOff, setGoogleOff] = useState(false);
  // the password form shows only with the password on (AC-46), and with it the public key of the challenge
  const [password, setPassword] = useState<{
    on: boolean;
    siteKey: string | null;
  }>({ on: false, siteKey: null });
  const google = useGoogleStart(search.returnTo);
  const { startedRef } = google;
  const [reconnected, setReconnected] = useState(false);
  // bumped by "Tentar novamente" (Google off): the lookups run again
  const [lookupRound, setLookupRound] = useState(0);
  const [passwordOpen, setPasswordOpen] = useState(false);
  // counted in the `offline` event itself: an answer can arrive before the effect of that lookup is cleaned up
  const dropsRef = useRef(0);
  const passwordAcceptedRef = useRef(false);

  useEffect(() => {
    document.title = documentTitle(SIGN_IN_PAGE_TITLE);
  }, []);

  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      setReconnected(true);
      // a drop and a return can be rendered together, with `online` unchanged: the lookup still has to run again
      setLookupRound((round) => round + 1);
    };
    const goOffline = () => {
      dropsRef.current += 1;
      setOnline(false);
      setReconnected(false);
      // the Google button shows, off; an entry under way waits for a lookup that starts after this drop
      setPhase(afterDrop);
    };
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  // Someone who is already in goes straight to the destination; the same lookup is what a return from
  // Google meets. With no connection nothing goes to the network: the screen says so and waits.
  useEffect(() => {
    if (!online) {
      return;
    }
    let current = true;
    const dropsAtStart = dropsRef.current;
    const gone = () => !current || dropsRef.current !== dropsAtStart;
    const slowTimer = setTimeout(() => setSlowCheck(true), SLOW_CHECK_MS);
    Promise.all([hasSession(), loadAuthMethods()])
      .then(([inside, methods]) => {
        if (gone()) {
          return;
        }
        clearTimeout(slowTimer);
        // `motivo=sessao` says the app was just refused with this very session: going back to `voltar` would
        // be refused again and bring the person here again, so the screen stays and offers the button. A password
        // accepted here made a new session, not the refused one
        if (
          inside &&
          (search.reason !== "sessao" || passwordAcceptedRef.current)
        ) {
          // the person already tapped the button while this was running: the Google start is under way, leave it be
          if (startedRef.current) {
            return;
          }
          setPhase("entering");
          window.location.replace(search.returnTo ?? "/");
          return;
        }
        setGoogleOff(methods?.google === false);
        // no answer says nothing about the password: what is on the screen stays, and at first that is Google alone
        if (methods) {
          setPassword(passwordMethod(methods));
        }
        setPhase(doneChecking);
      })
      .catch(() => {
        if (!gone()) {
          clearTimeout(slowTimer);
          setPhase(doneChecking);
        }
      });
    return () => {
      current = false;
      clearTimeout(slowTimer);
    };
  }, [online, search.reason, search.returnTo, lookupRound, startedRef]);

  const handleSignedIn = useCallback(() => {
    passwordAcceptedRef.current = true;
    // accepted with the connection already gone: the drop came first, and the lookup of the return decides
    setPhase(isOnline() ? "entering" : "entry-cut");
    window.location.replace(search.returnTo ?? "/");
  }, [search.returnTo]);

  const retryFocus = useRetryFocus({ googleOff, online, phase });
  const enteringId = useId();
  const entering = isEntering(phase);

  const handleRetry = useCallback(() => {
    // `aria-disabled` does not stop Enter or Space: a lookup now would bring the form back over the entry under way
    if (entering) {
      return;
    }
    setSlowCheck(false);
    setPhase("checking");
    setLookupRound((round) => round + 1);
  }, [entering]);

  const alertText = google.failure
    ? failureText[google.failure]
    : (errorText(search.error) ?? (googleOff ? GOOGLE_NOT_OFFERED : null));
  const showGoogleHelp = google.failure === null && search.error === "google";

  const reason = reasonText(search.reason);
  // The button does not wait for the lookups, which only send away someone who is already in or turn it off: once
  // the check is slow it is there, active, beside "Verificando…". A quick check (the return from Google) never
  // shows it, so it does not flash before "Entrando…".
  const showButton = !entering && (phase === "ready" || slowCheck || googleOff);

  return (
    <EntryScreen
      help
      settling={!showButton}
      title={SIGN_IN_TITLE}
      titleRef={retryFocus.titleRef}
    >
      {reason ? <p className="text-sm">{reason}</p> : null}

      {alertText ? (
        <EntryAlert key={alertText}>
          {alertText}
          {showGoogleHelp ? (
            <>
              <br />
              {GOOGLE_ERROR_HELP}
            </>
          ) : null}
        </EntryAlert>
      ) : null}

      <ConnectionNotice online={online} reconnected={reconnected} />

      {entering ? (
        <EntryStatus id={enteringId}>{SIGN_IN_ENTERING}</EntryStatus>
      ) : null}
      {phase === "checking" && slowCheck ? (
        <EntryStatus>{SIGN_IN_CHECKING}</EntryStatus>
      ) : null}

      {showButton ? (
        <div className="grid gap-2" ref={retryFocus.googleRef}>
          <GoogleButton
            disabled={!online || googleOff}
            onClick={google.start}
            outline={passwordOpen && password.on}
            pending={google.starting}
          />
          <p className={SUPPORT_CLASS}>{SIGN_IN_FIRST_TIME}</p>
        </div>
      ) : null}

      {googleOff && online ? (
        <GoogleRetryButton
          enteringId={enteringId}
          focus={retryFocus}
          onClick={handleRetry}
          phase={phase}
        />
      ) : null}

      <PasswordSection
        online={online}
        onOpenChange={setPasswordOpen}
        onSignedIn={handleSignedIn}
        onUnverified={onUnverified}
        password={password}
        phase={phase}
      />
    </EntryScreen>
  );
}

/**
 * `/entrar`, or "Confirme seu e-mail" after a right password on an e-mail not yet confirmed: the address
 * stays in memory only (AC-50), never in the URL or in storage.
 */
export function SignInPage() {
  // whoever signs in here may not be who read the closed stores last: their names are not kept for the next person
  useEffect(() => {
    clearClosedStores(browserStorage());
  }, []);
  const [unverified, setUnverified] = useState<{
    email: string;
    siteKey: string | null;
  } | null>(null);
  if (unverified) {
    return (
      <ConfirmEmailPanel
        email={unverified.email}
        intro={CONFIRM_PENDING_SIGN_IN}
        siteKey={unverified.siteKey}
      />
    );
  }
  return <SignInScreen onUnverified={setUnverified} />;
}
