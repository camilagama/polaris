import {
  LEGAL_PATHS,
  type LegalDocumentId,
} from "@polaris/domain/legal/legal-documents";
import {
  type FocusEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Alert, AlertDescription, AlertTitle } from "@/ui/alert";
import { Checkbox } from "@/ui/checkbox";
import { Field, FieldError, FieldLabel } from "@/ui/field";
import { NEW_TAB_HINT, NewTabHint } from "@/ui/new-tab-hint";
import { TextLink } from "@/ui/text-link";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { documentTitle } from "../../app-shell/navigation-model";
import {
  acceptanceReturnPath,
  announceLegalAcceptance,
} from "../../lib/legal-acceptance";
import { orpcClient } from "../../lib/orpc";
import { readWithRetry } from "../../lib/read-with-retry";
import { signInPath } from "../../lib/sign-in-path";
import { useFocusTitleWhenGone } from "../../lib/use-focus-title-when-gone";
import { OFFLINE_RUNTIME_ENABLED } from "../../offline/runtime/enabled";
import { SignedInAs } from "../../offline/runtime/logout-control";
import { IdleRuntimeProvider } from "../../offline/runtime/runtime-provider";
import {
  EntryAlert,
  EntryLinkButton,
  EntryRetry,
  EntryScreen,
  EntryStatus,
  EntrySuccess,
  SubmitButton,
} from "../../sign-in/entry-ui";
import { LEGAL_PAGE_TITLES } from "../legal-routes";
import {
  type AcceptanceLoad,
  acceptanceCheckboxLabel,
  acceptanceIntro,
  acceptanceLoadAfterFailure,
  acceptanceLoadFrom,
  acceptanceSubmitFailure,
  acceptanceVersionLine,
  type PendingLegalDocument,
} from "./acceptance-model";
import {
  ACCEPTANCE_CHECKBOX_MISSING,
  ACCEPTANCE_CONTINUE,
  ACCEPTANCE_DONE,
  ACCEPTANCE_GO_ON,
  ACCEPTANCE_LOAD_FAILED,
  ACCEPTANCE_LOADING,
  ACCEPTANCE_OFFLINE,
  ACCEPTANCE_OPENING,
  ACCEPTANCE_READ,
  ACCEPTANCE_READ_PRIVACY,
  ACCEPTANCE_READ_TERMS,
  ACCEPTANCE_SAVE_FAILED,
  ACCEPTANCE_SAVING,
  ACCEPTANCE_TITLE,
  ACCEPTANCE_VERSION_CHANGED,
  ACCEPTANCE_WHAT_CHANGED,
} from "./acceptance-texts";

const READ_LINK_TEXT: Readonly<Record<LegalDocumentId, string>> = {
  privacy: ACCEPTANCE_READ_PRIVACY,
  terms: ACCEPTANCE_READ_TERMS,
};

/** Both pages are linked, always, and open in another tab so the box keeps its state (AC-70, L1). */
function ReadLinks({ focus }: { focus: RetryFocus }) {
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-6 p-0 text-sm">
      {(["terms", "privacy"] as const).map((document) => (
        <li className="flex min-h-8 touch:min-h-11 items-center" key={document}>
          <TextLink
            href={LEGAL_PATHS[document]}
            onBlur={focus.onBlur}
            onFocus={focus.onFocus}
            rel="noopener noreferrer"
            target="_blank"
          >
            {READ_LINK_TEXT[document]}
            <NewTabHint />
          </TextLink>
        </li>
      ))}
    </ul>
  );
}

function PendingList({
  pending,
}: {
  pending: readonly PendingLegalDocument[];
}) {
  return (
    <ul className="m-0 grid list-none gap-3 p-0">
      {pending.map((item) => (
        <li className="grid gap-1.5" key={item.document}>
          <div className="flex items-center justify-between gap-3">
            <div className="grid">
              <p className="font-medium">{LEGAL_PAGE_TITLES[item.document]}</p>
              <p className={SUPPORT_CLASS}>{acceptanceVersionLine(item)}</p>
            </div>
            <TextLink
              className="shrink-0 text-sm"
              href={LEGAL_PATHS[item.document]}
              rel="noopener noreferrer"
              target="_blank"
            >
              {ACCEPTANCE_READ}
              <span className="sr-only">
                {READ_LINK_TEXT[item.document].slice(ACCEPTANCE_READ.length)} (
                {NEW_TAB_HINT})
              </span>
            </TextLink>
          </div>
          {item.changes ? (
            <Alert className="bg-muted/60 text-foreground">
              <AlertTitle>{ACCEPTANCE_WHAT_CHANGED}</AlertTitle>
              <AlertDescription className="text-foreground">
                {item.changes}
              </AlertDescription>
            </Alert>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

interface AcceptanceFormProps {
  onAccepted: () => void;
  onSessionRequired: () => void;
  onVersionChanged: () => void;
  pending: readonly PendingLegalDocument[];
  versionChanged: boolean;
}

/**
 * The box starts unticked and "Aceitar e continuar" is never disabled for want of it: the screen says what is
 * missing (V6). Only the server records the acceptance; this screen sends the versions it shows.
 */
function AcceptanceForm({
  onAccepted,
  onSessionRequired,
  onVersionChanged,
  pending,
  versionChanged,
}: AcceptanceFormProps) {
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(
    versionChanged ? ACCEPTANCE_VERSION_CHANGED : null
  );
  const checkboxRef = useRef<HTMLSpanElement>(null);

  const handleChange = useCallback((value: boolean) => {
    setChecked(value);
    if (value) {
      setError(null);
    }
  }, []);

  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (saving) {
        return;
      }
      if (!checked) {
        setError(ACCEPTANCE_CHECKBOX_MISSING);
        checkboxRef.current?.focus();
        return;
      }
      setSaving(true);
      setError(null);
      orpcClient.account
        .acceptLegal({
          documents: pending.map((item) => ({
            document: item.document,
            version: item.version,
          })),
        })
        .then((result) => {
          if (result.pending.length === 0) {
            onAccepted();
            return;
          }
          setSaving(false);
          onVersionChanged();
        })
        .catch((failure: unknown) => {
          setSaving(false);
          const kind = acceptanceSubmitFailure(failure);
          if (kind === "session_required") {
            onSessionRequired();
          } else if (kind === "version_changed") {
            onVersionChanged();
          } else {
            setError(
              navigator.onLine ? ACCEPTANCE_SAVE_FAILED : ACCEPTANCE_OFFLINE
            );
          }
        });
    },
    [checked, onAccepted, onSessionRequired, onVersionChanged, pending, saving]
  );

  // the missing box takes the focus itself and says so at the box; any other error is an alert of the page
  const boxMissing = error === ACCEPTANCE_CHECKBOX_MISSING;
  return (
    <form
      aria-label={ACCEPTANCE_TITLE}
      className="flex flex-col gap-4"
      noValidate
      onSubmit={handleSubmit}
    >
      <Field
        className="items-start gap-4"
        data-invalid={boxMissing || undefined}
        orientation="horizontal"
      >
        <Checkbox
          aria-describedby={boxMissing ? "acceptance-error" : undefined}
          aria-invalid={boxMissing || undefined}
          checked={checked}
          className="mt-0.5"
          id="acceptance-checkbox"
          onCheckedChange={handleChange}
          ref={checkboxRef}
        />
        <div className="grid gap-1">
          <FieldLabel
            className="block text-pretty font-normal leading-5"
            htmlFor="acceptance-checkbox"
          >
            {acceptanceCheckboxLabel(pending)}
          </FieldLabel>
          {boxMissing ? (
            <FieldError id="acceptance-error">{error}</FieldError>
          ) : null}
        </div>
      </Field>
      {error && !boxMissing ? (
        <EntryAlert id="acceptance-error" key={error}>
          {error}
        </EntryAlert>
      ) : null}
      <SubmitButton pending={saving} pendingText={ACCEPTANCE_SAVING}>
        {ACCEPTANCE_CONTINUE}
      </SubmitButton>
    </form>
  );
}

interface RetryFocus {
  onBlur: (event: FocusEvent<HTMLElement>) => void;
  onFocus: () => void;
}

function AcceptanceBody({
  load,
  onAccepted,
  onRetry,
  onSessionRequired,
  onVersionChanged,
  retryFocus,
  returnTo,
  round,
  versionChanged,
}: {
  load: AcceptanceLoad;
  onAccepted: () => void;
  onRetry: () => void;
  onSessionRequired: () => void;
  onVersionChanged: () => void;
  retryFocus: RetryFocus;
  returnTo: string;
  round: number;
  versionChanged: boolean;
}) {
  if (load.status === "loading") {
    return <EntryStatus>{ACCEPTANCE_LOADING}</EntryStatus>;
  }
  if (load.status === "session_required") {
    return <EntryStatus>{ACCEPTANCE_OPENING}</EntryStatus>;
  }
  if (load.status === "error") {
    return (
      <>
        <EntryAlert>
          {load.offline ? ACCEPTANCE_OFFLINE : ACCEPTANCE_LOAD_FAILED}
        </EntryAlert>
        <EntryRetry
          onBlur={retryFocus.onBlur}
          onClick={onRetry}
          onFocus={retryFocus.onFocus}
        />
      </>
    );
  }
  if (load.status === "done") {
    return (
      <>
        <EntrySuccess>{ACCEPTANCE_DONE}</EntrySuccess>
        <EntryLinkButton href={returnTo}>{ACCEPTANCE_GO_ON}</EntryLinkButton>
      </>
    );
  }
  return (
    <>
      {/* the reading comes before the box and the button ("Ler" in each line): "li" has to be true */}
      <PendingList pending={load.pending} />
      <AcceptanceForm
        // a new read (the versions changed) starts the form again, with the box unticked
        key={round}
        onAccepted={onAccepted}
        onSessionRequired={onSessionRequired}
        onVersionChanged={onVersionChanged}
        pending={load.pending}
        versionChanged={versionChanged}
      />
    </>
  );
}

/**
 * `/aceite` (ADR 0100): outside the shell, with no menu and no organization. It reads what is still to
 * accept, records the acceptance and goes back to `voltar`. "Entrou como … Não é você? Sair" stays at the foot,
 * so a person who does not accept can leave. On the entry card of the interface v5.1.
 */
export function AcceptancePage() {
  const [returnTo] = useState(() =>
    acceptanceReturnPath(window.location.search)
  );
  const [load, setLoad] = useState<AcceptanceLoad>({ status: "loading" });
  const [round, setRound] = useState(0);
  const [versionChanged, setVersionChanged] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const focus = useFocusTitleWhenGone<HTMLHeadingElement>(
    load.status === "error"
  );
  const showReadLinks = leaving || load.status !== "pending";
  const readLinksFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    showReadLinks,
    focus.title
  );

  useEffect(() => {
    document.title = documentTitle(ACCEPTANCE_TITLE);
  }, []);

  useEffect(() => {
    let current = true;
    setLoad({ status: "loading" });
    readWithRetry(
      (signal) => orpcClient.account.legalStatus(undefined, { signal }),
      {
        isCurrent: () => current,
      }
    )
      .then((status) => {
        if (current) {
          setLoad(acceptanceLoadFrom(status.pending));
        }
      })
      .catch((error: unknown) => {
        if (current) {
          setLoad(acceptanceLoadAfterFailure(error, navigator.onLine));
        }
      });
    return () => {
      current = false;
    };
  }, [round]);

  // no session: the sign-in screen, coming back here afterwards
  useEffect(() => {
    if (load.status === "session_required") {
      window.location.assign(
        signInPath({
          reason: "sessao",
          returnTo: `${window.location.pathname}${window.location.search}`,
        })
      );
    }
  }, [load.status]);

  // offline, the retry happens by itself when the connection comes back
  useEffect(() => {
    if (load.status !== "error" || !load.offline) {
      return;
    }
    const retry = () => setRound((value) => value + 1);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [load]);

  const handleRetry = useCallback(() => setRound((value) => value + 1), []);
  const handleVersionChanged = useCallback(() => {
    setVersionChanged(true);
    setRound((value) => value + 1);
  }, []);
  const handleSessionRequired = useCallback(
    () => setLoad({ status: "session_required" }),
    []
  );
  const handleAccepted = useCallback(() => {
    setLeaving(true);
    announceLegalAcceptance();
    window.location.replace(returnTo);
  }, [returnTo]);

  return (
    <EntryScreen
      legalLinks={false}
      support={
        load.status === "pending" ? acceptanceIntro(load.pending) : undefined
      }
      title={ACCEPTANCE_TITLE}
      titleRef={focus.title}
      width="wide"
    >
      {leaving ? (
        <EntryStatus>{ACCEPTANCE_OPENING}</EntryStatus>
      ) : (
        <AcceptanceBody
          load={load}
          onAccepted={handleAccepted}
          onRetry={handleRetry}
          onSessionRequired={handleSessionRequired}
          onVersionChanged={handleVersionChanged}
          retryFocus={focus}
          returnTo={returnTo}
          round={round}
          versionChanged={versionChanged}
        />
      )}
      {showReadLinks ? <ReadLinks focus={readLinksFocus} /> : null}
      {/* after the read: under a body whose height is not known yet, the line would be pushed down when it comes */}
      {load.status === "loading" ? null : (
        <IdleRuntimeProvider>
          <SignedInAs endsWithoutRuntime={!OFFLINE_RUNTIME_ENABLED} />
        </IdleRuntimeProvider>
      )}
    </EntryScreen>
  );
}
