import {
  type FormEvent,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { documentTitle } from "../app-shell/navigation-model";
import {
  BackToSignIn,
  ChallengeArea,
  challengeAlertId,
  EntryAlert,
  EntryConnectionNotice,
  EntryGate,
  EntryLinkButton,
  EntryNotice,
  EntryScreen,
  EntrySuccess,
  SubmitButton,
  useReveal,
} from "./entry-ui";
import { heldByRequirements, NewPasswordField } from "./new-password-field";
import {
  isRequirementProblem,
  newPasswordProblem,
  postAuth,
  resetOutcome,
  takeFragmentToken,
} from "./password-model";
import {
  ASK_NEW_LINK,
  CHALLENGE_BLOCKED_LINK,
  failureText,
  GO_TO_SIGN_IN,
  NEW_PASSWORD_LABEL,
  newPasswordText,
  RESET_BUTTON,
  RESET_BUTTON_PENDING,
  RESET_DONE,
  RESET_LINK_GONE_AFTER_DOUBT,
  RESET_LINK_INVALID,
  RESET_NO_LINK,
  RESET_OFFLINE,
  RESET_PAGE_TITLE,
  RESET_TITLE,
  RESET_UNCONFIRMED,
} from "./password-texts";
import { challengeToken, useChallenge } from "./turnstile";
import { refuseSubmit, useEntryConnection } from "./use-entry-connection";

type ResetPhase = "done" | "form" | "link-invalid";

export function ResetPasswordForm({
  siteKey,
  titleRef,
  token,
}: {
  siteKey: string | null;
  titleRef?: RefObject<HTMLHeadingElement | null>;
  token: string;
}) {
  const challenge = useChallenge(siteKey, "password_reset");
  const formId = useId();
  const offlineId = `${formId}-offline`;
  const [password, setPassword] = useState("");
  const [visible, toggleVisible, hide] = useReveal();
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordFlagged, setPasswordFlagged] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const { blockedHidden, loading, online, submitRef, watchDrops } =
    useEntryConnection(challenge, setAlert);
  const [pending, setPending] = useState(false);
  const [phase, setPhase] = useState<ResetPhase>("form");
  const unconfirmed = useRef<boolean>(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  const handlePassword = useCallback((value: string) => {
    setPassword(value);
    setPasswordError(null);
  }, []);

  const submit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (pending) {
        return;
      }
      hide();
      setAlert(null);
      const problem = newPasswordProblem(password);
      const ruleMissing = problem !== null && isRequirementProblem(problem);
      setPasswordFlagged(ruleMissing);
      setPasswordError(
        problem && !ruleMissing ? newPasswordText(problem) : null
      );
      if (problem) {
        passwordRef.current?.focus();
        return;
      }
      setPending(true);
      const droppedSince = watchDrops();
      const challenged = await challengeToken(challenge);
      // the connection went during the confirmation: nothing is sent, even if it is back, until the person asks again
      if (droppedSince()) {
        setPending(false);
        // an earlier try may have changed the password: the doubt stays said
        if (unconfirmed.current) {
          setAlert(RESET_UNCONFIRMED);
        }
        return;
      }
      if ("failure" in challenged) {
        setPending(false);
        setAlert(failureText(challenged.failure, "reset"));
        return;
      }
      const outcome = resetOutcome(
        await postAuth(
          "/api/auth/reset-password",
          { newPassword: password, token },
          { turnstileToken: challenged.token }
        )
      );
      setPending(false);
      switch (outcome.kind) {
        case "done":
          setPassword("");
          setPhase("done");
          return;
        case "link-invalid":
          setPassword("");
          setPhase("link-invalid");
          return;
        case "unconfirmed":
          unconfirmed.current = true;
          setAlert(RESET_UNCONFIRMED);
          return;
        case "password":
          setPasswordError(newPasswordText(outcome.problem));
          passwordRef.current?.focus();
          return;
        default:
          setAlert(failureText(outcome.failure, "reset"));
      }
    },
    [challenge, hide, password, pending, token, watchDrops]
  );

  if (phase === "done") {
    return (
      <EntryScreen help title={RESET_TITLE}>
        <EntrySuccess>{RESET_DONE}</EntrySuccess>
        <EntryLinkButton href="/entrar">{GO_TO_SIGN_IN}</EntryLinkButton>
      </EntryScreen>
    );
  }
  if (phase === "link-invalid") {
    return (
      <ResetLinkMissing
        text={
          unconfirmed.current ? RESET_LINK_GONE_AFTER_DOUBT : RESET_LINK_INVALID
        }
      />
    );
  }
  return (
    <EntryScreen help title={RESET_TITLE} titleRef={titleRef}>
      {alert ? <EntryAlert>{alert}</EntryAlert> : null}
      <EntryConnectionNotice
        id={offlineId}
        offline={online ? null : RESET_OFFLINE}
      />
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={online && loading !== "again" ? submit : refuseSubmit}
      >
        <NewPasswordField
          error={passwordError}
          fieldRef={passwordRef}
          flagged={passwordFlagged}
          id={`${formId}-password`}
          label={NEW_PASSWORD_LABEL}
          name="new-password"
          onChange={handlePassword}
          onToggle={toggleVisible}
          value={password}
          visible={visible}
        />
        {/* a reload would lose the link: the text sends the person back to the e-mail, with no retry here */}
        <ChallengeArea
          alertId={challengeAlertId(formId)}
          blockedText={CHALLENGE_BLOCKED_LINK}
          challenge={challenge}
          hideBlocked={blockedHidden}
          retry={false}
        />
        <SubmitButton
          alertId={challengeAlertId(formId)}
          challenge={blockedHidden ? undefined : challenge}
          disabled={loading === "first"}
          heldBy={heldByRequirements(`${formId}-password`, password)}
          offBy={online ? undefined : offlineId}
          pending={pending}
          pendingText={RESET_BUTTON_PENDING}
          ref={submitRef}
          waiting={loading === "again"}
        >
          {RESET_BUTTON}
        </SubmitButton>
      </form>
      {alert === RESET_UNCONFIRMED ? <BackToSignIn /> : null}
    </EntryScreen>
  );
}

/** `neutral`: the page was opened without its link, which is an instruction and not a failure. */
export function ResetLinkMissing({
  neutral = false,
  text,
  titleRef,
}: {
  neutral?: boolean;
  text: string;
  titleRef?: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <EntryScreen help title={RESET_TITLE} titleRef={titleRef}>
      {neutral ? (
        <EntryNotice>{text}</EntryNotice>
      ) : (
        <EntryAlert>{text}</EntryAlert>
      )}
      <EntryLinkButton href="/esqueci-a-senha">{ASK_NEW_LINK}</EntryLinkButton>
      <BackToSignIn />
    </EntryScreen>
  );
}

/**
 * `/redefinir-senha#token=…` (AC-53, ADR 0100): the token leaves the address bar on the first render,
 * before the challenge script loads, and lives only in memory. A reload has no token: the page asks for
 * the link again instead of saying it expired (V2).
 */
export function ResetPasswordPage() {
  const [token] = useState(() =>
    takeFragmentToken(window.location, window.history)
  );
  useEffect(() => {
    document.title = documentTitle(RESET_PAGE_TITLE);
  }, []);
  return (
    <EntryGate help title={RESET_TITLE}>
      {(methods) =>
        token ? (
          <ResetPasswordForm
            siteKey={methods.siteKey}
            titleRef={methods.titleRef}
            token={token}
          />
        ) : (
          <ResetLinkMissing
            neutral
            text={RESET_NO_LINK}
            titleRef={methods.titleRef}
          />
        )
      }
    </EntryGate>
  );
}
