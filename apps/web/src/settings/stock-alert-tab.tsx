import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { Button } from "@/ui/button";
import { Field, FieldLabel } from "@/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/ui/input-group";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { ResultNotice } from "@/ui/result-notice";
import { FieldSkeleton } from "@/ui/skeleton";
import { useFeedbackFocus } from "@/ui/use-feedback-focus";
import {
  connectionControlProps,
  useConnectionNoticeForm,
} from "../app-shell/connection-required-notice";
import { ScreenTitle, TitleLine } from "../app-shell/screen-title";
import { useConnectionReturn, workerAnswers } from "../lib/browser-connection";
import { useCurrentOrganization } from "../lib/current-organization";
import { SAVE_CHANGES_TEXT, SAVING_TEXT } from "../lib/save-text";
import { browserStorage } from "../lib/current-organization-model";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import {
  ACCESS_DENIED_TEXT,
  CHANGE_FAILED_TEXT,
  commonOrInDoubtMessage,
  isConnectionFailure,
  readErrorMessage,
  rpcErrorCode,
} from "../lib/rpc-error";
import { writeStockSettingsCache } from "../lib/stock-settings-cache";
import { useHoldSwap } from "../lib/unsent-work";
import { useFocusTitleWhenGone } from "../lib/use-focus-title-when-gone";
import { useIsMobile } from "../lib/use-mobile";
import { describedBy, FieldTexts } from "../sales/sale-fields";
import {
  parseThreshold,
  STOCK_ALERT_ERROR,
  STOCK_ALERT_HINT,
  STOCK_ALERT_LABEL,
  savedNotice,
  thresholdText,
  unitWord,
} from "./stock-alert-model";

const TITLE_ID = "stock-alert-title";
const READ_SUBJECT = "o aviso de estoque baixo";

function saveFailureText(cause: unknown): string {
  const code = rpcErrorCode(cause);
  if (code === "FORBIDDEN") {
    return ACCESS_DENIED_TEXT;
  }
  if (code === "BAD_REQUEST") {
    return STOCK_ALERT_ERROR;
  }
  return commonOrInDoubtMessage(cause, undefined) ?? CHANGE_FAILED_TEXT;
}

/**
 * Estoque, a tab of Configurações: the limit of units from which a variant shows as Baixo, empty for the warning off.
 * Online only, like the other tabs that save on the server; each read and each save leaves a copy of the limit on the
 * device for a screen that marks Baixo without a connection. It is drawn again for each store, so a save or a read in
 * flight for one never lands on another.
 */
export function StockAlertTab() {
  const { organizationId } = useCurrentOrganization();
  return (
    <StockAlertForm key={organizationId} organizationId={organizationId} />
  );
}

function StockAlertForm({ organizationId }: { organizationId: string }) {
  const phone = useIsMobile();
  const fieldId = useId();
  const [text, setText] = useState("");
  const [savedText, setSavedText] = useState("");
  const [read, setRead] = useState(false);
  const [pending, setPending] = useState(false);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notLoaded, setNotLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const focusFeedback = useFeedbackFocus(feedbackRef);
  const retryFocus = useFocusTitleWhenGone<HTMLHeadingElement>(
    loadError !== null
  );
  useConnectionNoticeForm(read);
  useHoldSwap(read && !pending && text !== savedText);

  const load = useCallback(async () => {
    request.current += 1;
    const mine = request.current;
    const isLatest = () => mine === request.current;
    setLoading(true);
    setLoadError(null);
    try {
      const settings = await readWithRetry(
        (signal) =>
          orpcClient.stockSettings.get({ organizationId }, { signal }),
        { isCurrent: isLatest }
      );
      if (!isLatest()) {
        return;
      }
      writeStockSettingsCache(browserStorage(), organizationId, settings);
      setText(thresholdText(settings.lowStockThreshold));
      setSavedText(thresholdText(settings.lowStockThreshold));
      setNotLoaded(false);
      setRead(true);
    } catch (cause) {
      const offline =
        isLatest() && isConnectionFailure(cause) && !(await workerAnswers());
      // asked after the probe: a newer read may have concluded while it was out
      if (!isLatest()) {
        return;
      }
      if (offline) {
        setNotLoaded(true);
      } else {
        setNotLoaded(false);
        setLoadError(readErrorMessage(cause, READ_SUBJECT));
      }
    } finally {
      if (isLatest()) {
        setLoading(false);
      }
    }
  }, [organizationId]);

  useEffect(() => {
    setRead(false);
    setText("");
    setSavedText("");
    setNotice(null);
    setError(null);
    setFieldError(undefined);
    load().catch(() => undefined);
    return () => {
      request.current += 1;
    };
  }, [load]);

  const online = useConnectionReturn(() => {
    if (notLoaded || (loadError !== null && !read)) {
      load().catch(() => undefined);
    }
  });

  const change = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setText(event.target.value);
    setFieldError(undefined);
    setError(null);
    setNotice(null);
  }, []);

  const retry = useCallback(() => {
    load().catch(() => undefined);
  }, [load]);

  const save = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (pending || !online) {
        return;
      }
      const parsed = parseThreshold(text);
      if (!parsed.ok) {
        setFieldError(STOCK_ALERT_ERROR);
        setNotice(null);
        setError(null);
        inputRef.current?.focus();
        return;
      }
      setPending(true);
      setNotice(null);
      setError(null);
      try {
        const saved = await orpcClient.stockSettings.save({
          lowStockThreshold: parsed.value,
          organizationId,
        });
        request.current += 1;
        writeStockSettingsCache(browserStorage(), organizationId, saved);
        setText(thresholdText(saved.lowStockThreshold));
        setSavedText(thresholdText(saved.lowStockThreshold));
        setNotice(savedNotice(saved.lowStockThreshold));
      } catch (cause) {
        setError(saveFailureText(cause));
      } finally {
        setPending(false);
        focusFeedback();
      }
    },
    [focusFeedback, online, organizationId, pending, text]
  );

  return (
    <div className="grid gap-4">
      <TitleLine tabNamesIt={!phone}>
        <ScreenTitle ref={retryFocus.title} tabIndex={-1}>
          Estoque
        </ScreenTitle>
      </TitleLine>
      <ResultNotice error={error} notice={notice} regionRef={feedbackRef} />
      {loadError ? (
        <ReadErrorNotice
          busy={loading}
          message={loadError}
          onBlur={retryFocus.onBlur}
          onFocus={retryFocus.onFocus}
          onRetry={retry}
        />
      ) : null}
      {read ? (
        <Block aria-labelledby={TITLE_ID}>
          <BlockHeader id={TITLE_ID} level={3} title="Estoque baixo" />
          <BlockPanel>
            <form className="grid gap-4" noValidate onSubmit={save}>
              <Field data-invalid={Boolean(fieldError)}>
                <FieldLabel htmlFor={fieldId}>{STOCK_ALERT_LABEL}</FieldLabel>
                <InputGroup className="max-w-56">
                  <InputGroupInput
                    aria-describedby={describedBy(
                      fieldId,
                      fieldError,
                      STOCK_ALERT_HINT
                    )}
                    aria-invalid={fieldError ? true : undefined}
                    autoComplete="off"
                    id={fieldId}
                    inputMode="numeric"
                    onChange={change}
                    readOnly={pending}
                    ref={inputRef}
                    value={text}
                  />
                  <InputGroupAddon align="inline-end">
                    {unitWord(text)}
                  </InputGroupAddon>
                </InputGroup>
                <FieldTexts
                  error={fieldError}
                  hint={STOCK_ALERT_HINT}
                  id={fieldId}
                />
              </Field>
              <div>
                <Button
                  className="max-md:w-full"
                  size="xl"
                  aria-busy={pending || undefined}
                  type="submit"
                  {...connectionControlProps(online)}
                >
                  {pending ? SAVING_TEXT : SAVE_CHANGES_TEXT}
                </Button>
              </div>
            </form>
          </BlockPanel>
        </Block>
      ) : null}
      {read || loadError || !loading || (notLoaded && !online) ? null : (
        <FieldSkeleton />
      )}
    </div>
  );
}
