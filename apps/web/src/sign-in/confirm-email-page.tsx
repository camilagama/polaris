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
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { isCompleteEmail } from "./entry-progressive";
import {
  BackToSignIn,
  ChallengeArea,
  challengeAlertId,
  EmailInput,
  EntryAlert,
  EntryGate,
  EntryLinkButton,
  EntryRetry,
  EntryScreen,
  useMergedTitleRef,
  EntryStatus,
  EntrySuccess,
  SubmitButton,
} from "./entry-ui";
import {
  commonFailure,
  emailProblem,
  type LinkOutcome,
  linkOutcome,
  postAuth,
  takeFragmentToken,
} from "./password-model";
import {
  CONFIRM_CHECKING,
  CONFIRM_DONE,
  CONFIRM_DONE_TITLE,
  CONFIRM_EXPIRED,
  CONFIRM_INVALID,
  CONFIRM_NO_LINK,
  CONFIRM_NOT_ARRIVED,
  CONFIRM_PAGE_TITLE,
  CONFIRM_TITLE,
  EMAIL_LABEL,
  emailText,
  failureText,
  GO_TO_SIGN_IN,
  RESEND_BUTTON,
  RESEND_BUTTON_PENDING,
  RESENT,
} from "./password-texts";
import { challengeToken, useChallenge } from "./turnstile";

/** The resend, inside the card of its screen: the address is the one just sent or the one typed here. */
function ConfirmEmailForm({
  email,
  siteKey,
}: {
  email: string | null;
  siteKey: string | null;
}) {
  const challenge = useChallenge(siteKey, "verification_email");
  const formId = useId();
  const [typed, setTyped] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [resent, setResent] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  const handleTyped = useCallback((value: string) => {
    setTyped(value);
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
      const address = email ?? typed.trim();
      setAlert(null);
      setResent(false);
      if (email === null) {
        const problem = emailText(emailProblem(typed));
        setEmailError(problem);
        if (problem) {
          emailRef.current?.focus();
          return;
        }
      }
      setPending(true);
      const challenged = await challengeToken(challenge);
      if ("failure" in challenged) {
        setPending(false);
        setAlert(failureText(challenged.failure, "email"));
        return;
      }
      const answer = await postAuth(
        "/api/auth/send-verification-email",
        { email: address },
        { turnstileToken: challenged.token }
      );
      setPending(false);
      if (answer.status >= 200 && answer.status < 300) {
        setResent(true);
        return;
      }
      setAlert(failureText(commonFailure(answer), "email"));
    },
    [challenge, email, pending, typed]
  );

  return (
    <>
      {resent ? (
        // the same line for the address of the sign-up and the one typed here: the server may not have sent it
        <EntrySuccess>{RESENT}</EntrySuccess>
      ) : null}
      {alert ? <EntryAlert>{alert}</EntryAlert> : null}
      <form className="flex flex-col gap-4" noValidate onSubmit={submit}>
        <h2 className="text-section">{CONFIRM_NOT_ARRIVED}</h2>
        {email === null ? (
          <EmailInput
            autoComplete="username"
            error={emailError}
            fieldRef={emailRef}
            id={`${formId}-email`}
            label={EMAIL_LABEL}
            name="email"
            onChange={handleTyped}
            value={typed}
          />
        ) : null}
        <ChallengeArea
          alertId={challengeAlertId(formId)}
          challenge={challenge}
        />
        <SubmitButton
          alertId={challengeAlertId(formId)}
          challenge={challenge}
          disabled={challenge.state === "loading"}
          pending={pending}
          pendingText={RESEND_BUTTON_PENDING}
          variant="outline"
        >
          {RESEND_BUTTON}
        </SubmitButton>
      </form>
      <BackToSignIn />
    </>
  );
}

/**
 * "Confirme seu e-mail" with the resend (AC-48, V1). The address comes from memory only (the form the
 * person just sent); without it (a reload, the link page) the panel asks for it. Never in the URL or
 * in storage.
 */
export function ConfirmEmailPanel({
  email,
  help = false,
  intro,
  siteKey,
  titleRef,
}: {
  email: string | null;
  /** `/entrar` shows this panel without the line of help, as it always did. */
  help?: boolean;
  intro: string;
  siteKey: string | null;
  titleRef?: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <EntryScreen
      help={help}
      support={intro}
      title={CONFIRM_TITLE}
      titleRef={titleRef}
    >
      <ConfirmEmailForm email={email} siteKey={siteKey} />
    </EntryScreen>
  );
}

type Verification = "checking" | LinkOutcome;

export function VerifyLink({
  siteKey,
  titleRef,
  token,
}: {
  siteKey: string | null;
  titleRef?: RefObject<HTMLHeadingElement | null>;
  token: string;
}) {
  const [state, setState] = useState<Verification>("checking");
  const startedRef = useRef<boolean>(false);
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(
    state === "unavailable" || state === "limit"
  );
  const shownTitle = useMergedTitleRef(focus.title, titleRef);

  const verify = useCallback(() => {
    setState("checking");
    postAuth("/api/email-verification", { token })
      .then((answer) => setState(linkOutcome(answer)))
      .catch(() => setState("unavailable"));
  }, [token]);

  useEffect(() => {
    // one request per page load; "Tentar novamente" asks again
    if (!startedRef.current) {
      startedRef.current = true;
      verify();
    }
  }, [verify]);

  const linkFailed = state === "expired" || state === "invalid";
  const failedIntro = state === "expired" ? CONFIRM_EXPIRED : CONFIRM_INVALID;
  // one screen for every state: the title that took the focus is the same element when the answer comes
  return (
    <EntryScreen
      help
      support={linkFailed ? failedIntro : undefined}
      title={state === "done" ? CONFIRM_DONE_TITLE : CONFIRM_TITLE}
      titleRef={shownTitle}
    >
      {state === "checking" ? (
        <EntryStatus>{CONFIRM_CHECKING}</EntryStatus>
      ) : null}
      {state === "done" ? (
        <>
          <EntrySuccess>{CONFIRM_DONE}</EntrySuccess>
          <EntryLinkButton href="/entrar">{GO_TO_SIGN_IN}</EntryLinkButton>
        </>
      ) : null}
      {linkFailed ? <ConfirmEmailForm email={null} siteKey={siteKey} /> : null}
      {state === "limit" || state === "unavailable" ? (
        <>
          <EntryAlert>
            {failureText(state === "limit" ? "limit" : "unavailable", "other")}
          </EntryAlert>
          <EntryRetry
            onBlur={focus.onBlur}
            onClick={verify}
            onFocus={focus.onFocus}
          />
        </>
      ) : null}
    </EntryScreen>
  );
}

/**
 * `/confirmar-email#token=…` (AC-48): the token leaves the address bar on the first render and goes in
 * the body of `POST /api/email-verification`. A link used before answers "confirmed" again, so a reload
 * never shows a false "link expired" (V2); with no token the page offers a new e-mail.
 */
export function ConfirmEmailPage() {
  const [token] = useState(() =>
    takeFragmentToken(window.location, window.history)
  );
  useEffect(() => {
    document.title = documentTitle(CONFIRM_PAGE_TITLE);
  }, []);
  return (
    <EntryGate help title={CONFIRM_TITLE}>
      {(methods) =>
        token ? (
          <VerifyLink
            siteKey={methods.siteKey}
            titleRef={methods.titleRef}
            token={token}
          />
        ) : (
          <ConfirmEmailPanel
            email={null}
            help
            intro={CONFIRM_NO_LINK}
            siteKey={methods.siteKey}
            titleRef={methods.titleRef}
          />
        )
      }
    </EntryGate>
  );
}
