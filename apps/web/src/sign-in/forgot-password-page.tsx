import {
  type FormEvent,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Button } from "@/ui/button";
import { documentTitle } from "../app-shell/navigation-model";
import { isCompleteEmail } from "./entry-progressive";
import {
  BackToSignIn,
  ChallengeArea,
  challengeAlertId,
  EmailInput,
  EntryAlert,
  EntryConnectionNotice,
  EntryGate,
  EntryScreen,
  EntrySuccess,
  SubmitButton,
} from "./entry-ui";
import { takeForgotEmail } from "./forgot-email-memory";
import { commonFailure, emailProblem, postAuth } from "./password-model";
import {
  EMAIL_LABEL,
  emailText,
  FORGOT_BUTTON,
  FORGOT_BUTTON_PENDING,
  FORGOT_OFFLINE,
  FORGOT_SENT_AFTER,
  FORGOT_SENT_BEFORE,
  FORGOT_SENT_TITLE,
  FORGOT_SUPPORT,
  FORGOT_TITLE,
  FORGOT_USE_OTHER_EMAIL,
  failureText,
} from "./password-texts";
import { challengeToken, useChallenge } from "./turnstile";
import { refuseSubmit, useEntryConnection } from "./use-entry-connection";

function ForgotRequest({
  focusOnMount,
  initialEmail,
  onSent,
  siteKey,
  titleRef,
}: {
  focusOnMount: boolean;
  initialEmail: string;
  onSent: (email: string) => void;
  siteKey: string | null;
  titleRef: RefObject<HTMLHeadingElement | null>;
}) {
  const challenge = useChallenge(siteKey, "password_reset_request");
  const formId = useId();
  const offlineId = `${formId}-offline`;
  const [email, setEmail] = useState(initialEmail);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const { blockedHidden, loading, online, submitRef, watchDrops } =
    useEntryConnection(challenge, setAlert);
  const [pending, setPending] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusOnMount) {
      emailRef.current?.focus();
    }
  }, [focusOnMount]);

  const handleEmail = useCallback((value: string) => {
    setEmail(value);
    if (isCompleteEmail(value)) {
      setEmailError(null);
    }
  }, []);

  const submit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (pending) {
        return;
      }
      const problem = emailText(emailProblem(email));
      setEmailError(problem);
      setAlert(null);
      if (problem) {
        emailRef.current?.focus();
        return;
      }
      setPending(true);
      const droppedSince = watchDrops();
      const token = await challengeToken(challenge);
      // the connection went during the confirmation: nothing is sent, even if it is back, until the person asks again
      if (droppedSince()) {
        setPending(false);
        return;
      }
      if ("failure" in token) {
        setPending(false);
        setAlert(failureText(token.failure, "email"));
        return;
      }
      const answer = await postAuth(
        "/api/auth/request-password-reset",
        { email: email.trim() },
        { turnstileToken: token.token }
      );
      setPending(false);
      // the same answer whether the e-mail has an account or not (AC-49): only a refusal of the request differs
      if (answer.status >= 200 && answer.status < 300) {
        onSent(email.trim());
        return;
      }
      setAlert(failureText(commonFailure(answer), "email"));
    },
    [challenge, email, onSent, pending, watchDrops]
  );

  return (
    <>
      {alert ? <EntryAlert>{alert}</EntryAlert> : null}
      <EntryConnectionNotice
        id={offlineId}
        offline={online ? null : FORGOT_OFFLINE}
      />
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={online && loading !== "again" ? submit : refuseSubmit}
      >
        <EmailInput
          autoComplete="username"
          error={emailError}
          fieldRef={emailRef}
          id={`${formId}-email`}
          label={EMAIL_LABEL}
          name="email"
          onChange={handleEmail}
          value={email}
        />
        <ChallengeArea
          alertId={challengeAlertId(formId)}
          challenge={challenge}
          hideBlocked={blockedHidden}
          titleRef={titleRef}
        />
        <SubmitButton
          alertId={challengeAlertId(formId)}
          challenge={blockedHidden ? undefined : challenge}
          disabled={loading === "first"}
          offBy={online ? undefined : offlineId}
          pending={pending}
          pendingText={FORGOT_BUTTON_PENDING}
          ref={submitRef}
          waiting={loading === "again"}
        >
          {FORGOT_BUTTON}
        </SubmitButton>
      </form>
    </>
  );
}

/**
 * After the send the form and the support line give way to the notice, so the screen says one thing: look at the
 * e-mail. The form is not kept hidden: its challenge widget lives in it, and the way back mounts a new one.
 */
function ForgotPasswordForm({
  carriedEmail,
  siteKey,
  titleRef,
}: {
  carriedEmail: string;
  siteKey: string | null;
  titleRef: RefObject<HTMLHeadingElement | null>;
}) {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [draft, setDraft] = useState(carriedEmail);
  const [back, setBack] = useState(false);

  useEffect(() => {
    document.title = documentTitle(
      sentTo === null ? FORGOT_TITLE : FORGOT_SENT_TITLE
    );
  }, [sentTo]);

  const handleSent = useCallback((email: string) => {
    setDraft(email);
    setSentTo(email);
  }, []);
  const chooseOther = useCallback(() => {
    setBack(true);
    setSentTo(null);
  }, []);

  if (sentTo !== null) {
    return (
      <EntryScreen help title={FORGOT_SENT_TITLE}>
        <EntrySuccess>
          {FORGOT_SENT_BEFORE}{" "}
          <span className="inline-block max-w-full [overflow-wrap:anywhere]">
            {sentTo}
          </span>{" "}
          {FORGOT_SENT_AFTER}
        </EntrySuccess>
        <Button
          className="w-full"
          onClick={chooseOther}
          size="xl"
          type="button"
          variant="outline"
        >
          {FORGOT_USE_OTHER_EMAIL}
        </Button>
        <BackToSignIn />
      </EntryScreen>
    );
  }
  return (
    <EntryScreen
      help
      support={FORGOT_SUPPORT}
      title={FORGOT_TITLE}
      titleRef={titleRef}
    >
      <ForgotRequest
        focusOnMount={back}
        initialEmail={draft}
        onSent={handleSent}
        siteKey={siteKey}
        titleRef={titleRef}
      />
      <BackToSignIn />
    </EntryScreen>
  );
}

/** `/esqueci-a-senha` (AC-53): an e-mail, the challenge, and an answer that never says who has an account. */
export function ForgotPasswordPage() {
  const [carriedEmail] = useState(() => takeForgotEmail());
  useEffect(() => {
    document.title = documentTitle(FORGOT_TITLE);
  }, []);
  return (
    <EntryGate help title={FORGOT_TITLE}>
      {(methods) => (
        <ForgotPasswordForm
          carriedEmail={carriedEmail}
          siteKey={methods.siteKey}
          titleRef={methods.titleRef}
        />
      )}
    </EntryGate>
  );
}
