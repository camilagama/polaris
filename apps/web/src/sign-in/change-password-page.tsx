import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/utils";
import { Block, BlockPanel } from "@/ui/block";
import { Button } from "@/ui/button";
import { LinkButton } from "@/ui/link-button";
import { Separator } from "@/ui/separator";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import {
  ACCOUNT_HREF,
  ACCOUNT_LABEL,
  tabHref,
} from "../app-shell/navigation-model";
import { NotFoundPage } from "../app-shell/not-found-page";
import { ScreenTitle, useInTab } from "../app-shell/screen-title";
import { SessionEndedNotice } from "../app-shell/session-ended-notice";
import { useConnectionOnline } from "../lib/browser-connection";
import { focusIsLost } from "../lib/focus";
import { signInPath } from "../lib/sign-in-path";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { OFFLINE_RUNTIME_ENABLED } from "../offline/runtime/enabled";
import { useLogout } from "../offline/runtime/logout-control";
import {
  BlockedPanel,
  useKeepFocusOnSignOut,
} from "../offline/runtime/logout-panel";
import { useEntryMethods } from "./entry-methods";
import {
  EntryAlert,
  EntryRetry,
  EntryStatus,
  EntrySuccess,
  PasswordInput,
  SubmitButton,
  useReveal,
} from "./entry-ui";
import { heldByRequirements, NewPasswordField } from "./new-password-field";
import {
  changeOutcome,
  isRequirementProblem,
  newPasswordProblem,
  postAuth,
} from "./password-model";
import {
  CHANGE_BUTTON,
  CHANGE_BUTTON_PENDING,
  CHANGE_CANCEL,
  CHANGE_DONE,
  CHANGE_NO_PASSWORD,
  CHANGE_RECENT_BUTTON,
  CHANGE_RECENT_REQUIRED,
  CHANGE_SUPPORT,
  CHANGE_TITLE,
  CHANGE_UNCONFIRMED,
  CURRENT_PASSWORD_LABEL,
  CURRENT_PASSWORD_WRONG,
  changeCancelLabel,
  changePausedText,
  failureText,
  NEW_PASSWORD_LABEL,
  newPasswordText,
  PAGE_LOADING,
  PAGE_UNAVAILABLE,
  PASSWORD_REQUIRED,
} from "./password-texts";

const ACCOUNT_SECURITY_PATH = tabHref("account", "senha");
/** A live but old login: "Sair" (a queue of this device protected first), then back here, as the Aparelhos tab does. */
const SIGN_IN_AGAIN = signInPath({
  reason: "recente",
  returnTo: ACCOUNT_SECURITY_PATH,
});

/** The pause of the changes of password, with the minutes the alert says and the moment it ends. */
interface Pause {
  minutes: number;
  until: number;
}

type Notice =
  | { kind: "alert"; text: string }
  | { kind: "done" }
  | { kind: "no-password" }
  | { kind: "recent" }
  | { kind: "session-ended" }
  | null;

/** A block of the page: the blocks stack with the same gap as the cards inside them. */
function UiBlock({ children }: { children: ReactNode }) {
  return (
    // the gap is the block's own padding, so a block that is not drawn leaves no gap behind
    <div className="grid gap-4 pb-4 last:pb-0">{children}</div>
  );
}

/** "Cancelar": back to Minha conta, without saving. A link in the look of an outline button. */
export function CancelLink() {
  return (
    <LinkButton
      aria-label={changeCancelLabel(ACCOUNT_LABEL)}
      className="w-full md:w-fit"
      href={ACCOUNT_HREF}
      size="xl"
      variant="outline"
    >
      {CHANGE_CANCEL}
    </LinkButton>
  );
}

function RecentLoginRequired() {
  const { logout, signOutRef } = useKeepFocusOnSignOut(
    useLogout(SIGN_IN_AGAIN, { endsWithoutRuntime: !OFFLINE_RUNTIME_ENABLED })
  );
  return (
    <>
      <UiBlock>
        <Block variant="plain">
          <div className="grid gap-3">
            <EntryAlert>{CHANGE_RECENT_REQUIRED}</EntryAlert>
            {logout.message ? (
              <EntryAlert focus={false}>{logout.message}</EntryAlert>
            ) : null}
            <Button
              className="w-full md:w-fit"
              disabled={logout.busy}
              onClick={logout.start}
              ref={signOutRef}
              size="lg"
              type="button"
            >
              {CHANGE_RECENT_BUTTON}
            </Button>
          </div>
        </Block>
      </UiBlock>
      <BlockedPanel logout={logout} />
    </>
  );
}

/** The alerts above the form: the pause, the outcome of the moment and, apart from it, the standing doubt. */
function FormAlerts({
  doubtInView,
  notice,
  pause,
  pauseAlertId,
}: {
  doubtInView: boolean;
  notice: Notice;
  pause: Pause | null;
  pauseAlertId: string;
}) {
  if (
    !(
      pause ||
      doubtInView ||
      notice?.kind === "done" ||
      notice?.kind === "alert" ||
      notice?.kind === "no-password"
    )
  ) {
    return null;
  }
  return (
    <UiBlock>
      {pause ? (
        <EntryAlert id={pauseAlertId}>
          {changePausedText(pause.minutes)}
        </EntryAlert>
      ) : null}
      {notice?.kind === "done" ? (
        <EntrySuccess>{CHANGE_DONE}</EntrySuccess>
      ) : null}
      {notice?.kind === "alert" ? <EntryAlert>{notice.text}</EntryAlert> : null}
      {doubtInView ? (
        <EntryAlert focus={false}>{CHANGE_UNCONFIRMED}</EntryAlert>
      ) : null}
      {notice?.kind === "no-password" ? (
        <EntryAlert>{CHANGE_NO_PASSWORD}</EntryAlert>
      ) : null}
    </UiBlock>
  );
}

export function ChangePasswordForm({
  titleId: pageTitleId,
}: {
  titleId?: string;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [currentVisible, toggleCurrent, hideCurrent] = useReveal();
  const [nextVisible, toggleNext, hideNext] = useReveal();
  const [currentError, setCurrentError] = useState<string | null>(null);
  const [nextError, setNextError] = useState<string | null>(null);
  const [nextFlagged, setNextFlagged] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [pending, setPending] = useState(false);
  const [pause, setPause] = useState<Pause | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const currentId = useId();
  const nextId = useId();
  const pauseAlertId = useId();
  const ownTitleId = useId();
  const titleId = pageTitleId ?? ownTitleId;
  const currentRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const paused = pause !== null;
  const online = useConnectionOnline();

  // the pause ends by itself: "Trocar senha" comes back without a reload
  useEffect(() => {
    if (!pause) {
      return;
    }
    const timer = setTimeout(
      () => {
        // committed before the check: the alert that held the focus is gone and the focus with it
        flushSync(() => setPause(null));
        if (focusIsLost()) {
          submitRef.current?.focus({ preventScroll: true });
        }
      },
      Math.max(0, pause.until - Date.now())
    );
    return () => clearTimeout(timer);
  }, [pause]);

  const changeCurrent = useCallback((value: string) => {
    setCurrent(value);
    setCurrentError(null);
  }, []);
  const changeNext = useCallback((value: string) => {
    setNext(value);
    setNextError(null);
  }, []);

  const submit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (pending || paused || !online) {
        return;
      }
      hideCurrent();
      hideNext();
      setNotice(null);
      const currentIssue = current.length === 0 ? PASSWORD_REQUIRED : null;
      const nextIssue = newPasswordProblem(next);
      setCurrentError(currentIssue);
      const ruleMissing = nextIssue !== null && isRequirementProblem(nextIssue);
      setNextFlagged(ruleMissing);
      setNextError(
        nextIssue && !ruleMissing ? newPasswordText(nextIssue) : null
      );
      if (currentIssue) {
        currentRef.current?.focus();
        return;
      }
      if (nextIssue) {
        nextRef.current?.focus();
        return;
      }
      setPending(true);
      const outcome = changeOutcome(
        await postAuth("/api/auth/change-password", {
          currentPassword: current,
          newPassword: next,
        })
      );
      setPending(false);
      switch (outcome.kind) {
        case "done":
          setUnconfirmed(false);
          setCurrent("");
          setNext("");
          setNotice({ kind: "done" });
          return;
        case "current-wrong":
          setCurrent("");
          setCurrentError(CURRENT_PASSWORD_WRONG);
          currentRef.current?.focus();
          return;
        case "unconfirmed":
          setUnconfirmed(true);
          setNotice({ kind: "alert", text: CHANGE_UNCONFIRMED });
          return;
        case "password":
          setNextError(newPasswordText(outcome.problem));
          nextRef.current?.focus();
          return;
        case "locked":
          setCurrent("");
          setPause({
            minutes: Math.ceil(outcome.retryAfterSeconds / 60),
            until: Date.now() + outcome.retryAfterSeconds * 1000,
          });
          return;
        case "no-password":
          setCurrent("");
          setNext("");
          setNotice({ kind: "no-password" });
          return;
        case "recent-required":
          // the form is hidden: nothing typed stays in memory
          setCurrent("");
          setNext("");
          setNotice({ kind: "recent" });
          return;
        case "session-ended":
          setCurrent("");
          setNext("");
          setNotice({ kind: "session-ended" });
          return;
        default:
          setNotice({
            kind: "alert",
            text: failureText(outcome.failure, "other"),
          });
      }
    },
    [current, hideCurrent, hideNext, next, online, paused, pending]
  );

  // an earlier doubt keeps its alert in view next to the alert or field error of the moment, without the
  // focus: the typed "current" password may be the new one already in force. It never repeats itself
  const doubtInView =
    unconfirmed &&
    !pending &&
    (notice === null ||
      (notice.kind === "alert" && notice.text !== CHANGE_UNCONFIRMED));

  return (
    <>
      <FormAlerts
        doubtInView={doubtInView}
        notice={notice}
        pause={pause}
        pauseAlertId={pauseAlertId}
      />
      {notice?.kind === "session-ended" ? (
        <SessionEndedNotice returnTo={ACCOUNT_SECURITY_PATH} />
      ) : null}
      {/* the login is too old: the only way on is "Entrar de novo", which signs out and clears the form */}
      {notice?.kind === "recent" ? <RecentLoginRequired /> : null}
      {/* an account of Google has no password to change: no form, only the alert above and the way out */}
      {notice?.kind === "no-password" ? (
        <UiBlock>
          <CancelLink />
        </UiBlock>
      ) : null}
      {notice?.kind === "recent" || notice?.kind === "no-password" ? null : (
        <UiBlock>
          <Block aria-labelledby={titleId}>
            <BlockPanel>
              <form
                className="flex max-w-sm flex-col gap-4"
                noValidate
                onSubmit={submit}
              >
                <PasswordInput
                  autoComplete="current-password"
                  error={currentError}
                  fieldRef={currentRef}
                  id={currentId}
                  label={CURRENT_PASSWORD_LABEL}
                  name="current-password"
                  onChange={changeCurrent}
                  onToggle={toggleCurrent}
                  value={current}
                  visible={currentVisible}
                />
                <NewPasswordField
                  error={nextError}
                  fieldRef={nextRef}
                  flagged={nextFlagged}
                  id={nextId}
                  label={NEW_PASSWORD_LABEL}
                  name="new-password"
                  onChange={changeNext}
                  onToggle={toggleNext}
                  value={next}
                  visible={nextVisible}
                />
                <Separator />
                <div className="flex flex-col gap-2 md:flex-row md:items-center">
                  <SubmitButton
                    className="md:w-fit"
                    heldBy={heldByRequirements(nextId, next)}
                    // off, naming why: the connection notice of the shell first, then the pause until its time is up
                    offBy={
                      connectionControlProps(online)["aria-describedby"] ??
                      (paused ? pauseAlertId : undefined)
                    }
                    pending={pending}
                    pendingText={CHANGE_BUTTON_PENDING}
                    ref={submitRef}
                  >
                    {CHANGE_BUTTON}
                  </SubmitButton>
                  <CancelLink />
                </div>
              </form>
            </BlockPanel>
          </Block>
        </UiBlock>
      )}
    </>
  );
}

/**
 * "Trocar senha" inside the app (AC-57, ADR 0044 item "baixo"): the current and the new password. The
 * server revokes the other sessions, changes the epoch of the leases and keeps this session; it asks for
 * a login of the last 15 minutes, as revoking a device does. Only with the password on (AC-46).
 */
export function ChangePasswordPage() {
  const { methods, retry } = useEntryMethods(undefined, false);
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(
    methods.state === "unavailable"
  );
  // alone, the page takes the focus to its title; as a tab of Minha conta the focus stays on the tab
  const inTab = useInTab();
  const { title } = focus;
  const titleId = useId();
  useEffect(() => {
    if (!inTab) {
      title.current?.focus();
    }
  }, [inTab, title]);
  if (methods.state === "off") {
    return <NotFoundPage pathname={window.location.pathname} />;
  }
  return (
    <div className="grid max-w-[34rem]">
      <UiBlock>
        <ScreenTitle id={titleId} ref={focus.title} tabIndex={-1}>
          {CHANGE_TITLE}
        </ScreenTitle>
        <p className={cn("text-pretty", SUPPORT_CLASS)}>{CHANGE_SUPPORT}</p>
        {methods.state === "loading" ? (
          <EntryStatus>{PAGE_LOADING}</EntryStatus>
        ) : null}
        {methods.state === "unavailable" ? (
          <>
            <EntryAlert>{PAGE_UNAVAILABLE}</EntryAlert>
            <EntryRetry
              onBlur={focus.onBlur}
              onClick={retry}
              onFocus={focus.onFocus}
            />
          </>
        ) : null}
      </UiBlock>
      {methods.state === "ready" ? (
        <ChangePasswordForm titleId={titleId} />
      ) : null}
    </div>
  );
}
