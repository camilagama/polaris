import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { describedByIds } from "@/lib/described-by";
import { withoutRetryAsk } from "@/lib/retry-notice";
import { isConnectionFailure, isServerFault } from "@/lib/rpc-error";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { FieldError } from "@/ui/field";
import { Label } from "@/ui/label";
import { RetryButton } from "@/ui/retry-button";
import { Separator } from "@/ui/separator";
import { SwitchSkeleton } from "@/ui/skeleton";
import { Switch } from "@/ui/switch";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { connectionControlProps } from "../app-shell/connection-required-notice";

const TITLE_ID = "email-preference-title";
const TIPS_ID = "email-preference-tips";
const TIPS_HELP_ID = "email-preference-tips-help";

const NOTICES_LABEL = "Avisos da conta e da cobrança";
const NOTICES_HELP = "Sempre enviados: fazem parte do serviço.";
const TIPS_LABEL = "Dicas para começar";
const TIPS_HELP =
  "Até 3 e-mails nos primeiros 14 dias de uma loja nova, para ajudar a fazer a primeira venda. Vale para todas as suas lojas.";
const SAVED_TEXT = "Salvo.";
const LOADING_TEXT = "Carregando…";
const SAVE_FAILED_TEXT = "Não deu para salvar. Tente novamente.";
const SAVE_NOT_CONFIRMED_TEXT =
  "Não deu para confirmar se foi salvo. Tente novamente.";

export interface EmailPreference {
  sent: number;
  tips: boolean;
}

export interface EmailPreferenceCalls {
  read: (isCurrent: () => boolean) => Promise<EmailPreference>;
  readRefusal: (error: unknown) => string;
  setTips: (on: boolean) => Promise<EmailPreference>;
}

function describedBy(online: boolean) {
  const offline = connectionControlProps(online);
  return {
    ...offline,
    "aria-describedby": describedByIds(
      TIPS_HELP_ID,
      offline["aria-describedby"]
    ),
  };
}

type Outcome = "failed" | "not-confirmed" | "saved" | null;

function useEmailPreference(
  calls: EmailPreferenceCalls,
  retryButton: RefObject<HTMLButtonElement | null>
) {
  const [preference, setPreference] = useState<EmailPreference | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // the same sentence on a second failure changes nothing in the page, so a new key makes the alert be said again
  const [failedReads, setFailedReads] = useState(0);
  const [saving, setSaving] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(null);
  // a second touch lands before React draws the busy state
  const savingRef = useRef<boolean>(false);
  // a read sent before a save would answer with the state from before it
  const latestRead = useRef(0);

  const reading = useRef<boolean>(false);
  const [readingNow, setReadingNow] = useState(false);
  // the button disappears with the error, so whether it held the focus has to be read before the answer is drawn
  const retryRead = useRef<number | null>(null);
  const focusSwitchOnDraw = useRef(false);

  const load = useCallback(() => {
    latestRead.current += 1;
    const read = latestRead.current;
    reading.current = true;
    setReadingNow(true);
    calls
      .read(() => read === latestRead.current)
      .then((answer) => {
        if (read === latestRead.current) {
          focusSwitchOnDraw.current =
            retryRead.current === read &&
            retryButton.current !== null &&
            document.activeElement === retryButton.current;
          setLoadError(null);
          setPreference(answer);
        }
      })
      .catch((error: unknown) => {
        if (read === latestRead.current) {
          setLoadError(calls.readRefusal(error));
          setFailedReads((count) => count + 1);
        }
      })
      .finally(() => {
        if (read === latestRead.current) {
          reading.current = false;
          setReadingNow(false);
        }
      });
  }, [calls, retryButton]);

  useEffect(() => {
    load();
    return () => {
      latestRead.current += 1;
      reading.current = false;
    };
  }, [load]);

  // a second touch lands before React draws the busy state
  const retry = useCallback(() => {
    if (!reading.current) {
      load();
      retryRead.current = latestRead.current;
    }
  }, [load]);

  // the answer of the save was lost or cut, so it may have been saved: the switch stays busy until the server says
  const confirmByReading = useCallback(
    async (on: boolean, saveToken: number) => {
      if (saveToken !== latestRead.current) {
        return;
      }
      latestRead.current += 1;
      const read = latestRead.current;
      try {
        const answer = await calls.read(() => read === latestRead.current);
        if (read !== latestRead.current) {
          return;
        }
        if (answer.tips === on) {
          setPreference(answer);
          setOutcome("saved");
        } else {
          setOutcome("failed");
        }
      } catch {
        if (read === latestRead.current) {
          setOutcome("not-confirmed");
        }
      }
    },
    [calls]
  );

  const choose = useCallback(
    (on: boolean) => {
      if (savingRef.current) {
        return;
      }
      savingRef.current = true;
      latestRead.current += 1;
      setSaving(true);
      setOutcome(null);
      const mine = latestRead.current;
      calls
        .setTips(on)
        .then((answer) => {
          setPreference(answer);
          setOutcome("saved");
        })
        .catch((error: unknown) =>
          isConnectionFailure(error) || isServerFault(error)
            ? confirmByReading(on, mine)
            : setOutcome("failed")
        )
        .finally(() => {
          savingRef.current = false;
          setSaving(false);
        });
    },
    [calls, confirmByReading]
  );

  return {
    choose,
    failedReads,
    focusSwitchOnDraw,
    loadError,
    outcome,
    preference,
    readingNow,
    retry,
    saving,
  };
}

/**
 * "Seus e-mails" in Seus dados (ADR 0106, D8): the tips series is the one preference the person turns on
 * and off, and it is the same one the link of the e-mail turns off, for every store of theirs. The account and billing
 * notices are listed with no control, because they are part of the service. A touch on the switch saves at once.
 */
export function EmailPreferenceCard({
  calls,
  online,
}: {
  calls: EmailPreferenceCalls;
  online: boolean;
}) {
  const retryButton = useRef<HTMLButtonElement>(null);
  const tipsSwitch = useRef<HTMLButtonElement>(null);
  const {
    choose,
    failedReads,
    focusSwitchOnDraw,
    loadError,
    outcome,
    preference,
    readingNow,
    retry,
    saving,
  } = useEmailPreference(calls, retryButton);

  useEffect(() => {
    if (preference && focusSwitchOnDraw.current) {
      focusSwitchOnDraw.current = false;
      tipsSwitch.current?.focus();
    }
  }, [focusSwitchOnDraw, preference]);

  const handleRetry = useCallback(() => {
    if (online) {
      retry();
    }
  }, [online, retry]);

  const handleChange = useCallback(
    (checked: boolean) => {
      if (online) {
        choose(checked);
      }
    },
    [choose, online]
  );

  return (
    <Block aria-labelledby={TITLE_ID}>
      <BlockHeader id={TITLE_ID} level={3} title="Seus e-mails" />
      <BlockPanel>
        <div className="grid gap-1">
          <p className="font-medium">{NOTICES_LABEL}</p>
          <p className={SUPPORT_CLASS}>{NOTICES_HELP}</p>
        </div>
        <Separator />
        {preference || !loadError ? (
          <div className="flex items-start justify-between gap-3">
            <div className="grid min-w-0 flex-1 gap-1">
              <Label
                className="font-medium"
                htmlFor={preference ? TIPS_ID : undefined}
              >
                {TIPS_LABEL}
              </Label>
              <p className={`${SUPPORT_CLASS} text-pretty`} id={TIPS_HELP_ID}>
                {TIPS_HELP}
              </p>
            </div>
            {preference ? (
              <Switch
                aria-busy={saving}
                checked={preference.tips}
                id={TIPS_ID}
                onCheckedChange={handleChange}
                ref={tipsSwitch}
                {...describedBy(online)}
              />
            ) : (
              <SwitchSkeleton />
            )}
          </div>
        ) : null}
        {loadError ? (
          <div className="grid justify-items-start gap-2">
            <FieldError key={failedReads}>
              {withoutRetryAsk(loadError)}
            </FieldError>
            <RetryButton
              aria-busy={readingNow}
              onClick={handleRetry}
              ref={retryButton}
              {...connectionControlProps(online)}
              {...(readingNow ? { "aria-disabled": true } : {})}
            />
          </div>
        ) : null}
        {preference && preference.sent > 0 ? (
          <p className={SUPPORT_CLASS}>
            Enviados até agora: {preference.sent} de 3.
          </p>
        ) : null}
        <div
          className={outcome === "saved" ? undefined : "-mt-(--card-spacing)"}
          role="status"
        >
          {outcome === "saved" ? (
            <p className="text-muted-foreground">{SAVED_TEXT}</p>
          ) : null}
          {preference || !readingNow ? null : (
            <p className="sr-only">{LOADING_TEXT}</p>
          )}
        </div>
        {outcome === "failed" ? (
          <FieldError>{SAVE_FAILED_TEXT}</FieldError>
        ) : null}
        {outcome === "not-confirmed" ? (
          <FieldError>{SAVE_NOT_CONFIRMED_TEXT}</FieldError>
        ) : null}
      </BlockPanel>
    </Block>
  );
}
