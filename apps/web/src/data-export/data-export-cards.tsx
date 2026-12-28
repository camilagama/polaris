import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Field, FieldError, FieldLabel, FieldSet } from "@/ui/field";
import { ResultAlert } from "@/ui/result-notice";
import { StatusLine } from "@/ui/status-line";
import { SUPPORT_CLASS } from "@/ui/title-class";
import { connectionControlProps } from "../app-shell/connection-required-notice";
import { focusIsLost } from "../lib/focus";
import { useNow } from "../lib/use-now";
import { DataExportList } from "./data-export-list";
import {
  ALREADY_RUNNING_TEXT,
  type DataExportItem,
  DEFAULT_EXPORT_FORMATS,
  EXPORT_FORMAT_OPTIONS,
  EXPORT_PERSONAL_DATA_TEXT,
  EXPORT_SUPPORT_TEXT,
  type ExportFormat,
  exportView,
  formatsProblem,
  orderedFormats,
  REQUEST_DONE_TEXT,
  type RequestRefusal,
} from "./data-export-model";

const REQUEST_TITLE_ID = "data-export-request-title";
const REQUEST_TITLE = "Pedir cópia";
const FORMATS_ERROR_ID = "data-export-formats-error";
const BLOCKED_REASON_ID = "data-export-blocked-reason";
const CLOCK_TICK_MS = 60_000;

export interface DataExportCalls {
  list: (isCurrent: () => boolean) => Promise<readonly DataExportItem[]>;
  listRefusal: (error: unknown) => string;
  request: (formats: ExportFormat[]) => Promise<{ id: string }>;
  requestRefusal: (error: unknown) => RequestRefusal;
}

/**
 * The list as the server gives it, read when the screen opens and on Atualizar only: the Workers Free plan counts each
 * call, and a copy takes up to an hour, so no read timer and no read on focus or on the return of the connection.
 */
function useExportList(calls: DataExportCalls) {
  const [exports, setExports] = useState<readonly DataExportItem[] | null>(
    null
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [failedReads, setFailedReads] = useState(0);
  const [refreshing, setRefreshing] = useState(true);
  const latestRead = useRef(0);

  const load = useCallback(async (): Promise<boolean> => {
    latestRead.current += 1;
    const read = latestRead.current;
    setRefreshing(true);
    try {
      const answer = await calls.list(() => read === latestRead.current);
      if (read !== latestRead.current) {
        return false;
      }
      setExports(answer);
      setLoadError(null);
      return true;
    } catch (error) {
      if (read === latestRead.current) {
        setLoadError(calls.listRefusal(error));
        setFailedReads((count) => count + 1);
      }
      return false;
    } finally {
      if (read === latestRead.current) {
        setRefreshing(false);
      }
    }
  }, [calls]);

  useEffect(() => {
    load().catch(() => undefined);
    return () => {
      latestRead.current += 1;
    };
  }, [load]);

  const add = useCallback((item: DataExportItem) => {
    // a read sent before the request would answer without it and take it off the screen
    latestRead.current += 1;
    setRefreshing(false);
    setExports((current) => [
      item,
      ...(current ?? []).filter((other) => other.id !== item.id),
    ]);
  }, []);

  return { add, exports, failedReads, load, loadError, refreshing };
}

type RequestOutcome =
  | { kind: "done" }
  | ({ kind: "refused" } & RequestRefusal)
  | null;

function FormatChoice({
  checked,
  disabled,
  label,
  onToggle,
  value,
}: {
  checked: boolean;
  disabled: boolean;
  label: string;
  onToggle: (value: ExportFormat, checked: boolean) => void;
  value: ExportFormat;
}) {
  const id = `data-export-format-${value}`;
  const handleChange = useCallback(
    (next: boolean) => onToggle(value, next),
    [onToggle, value]
  );
  return (
    <Field className="items-start" orientation="horizontal">
      <Checkbox
        checked={checked}
        className="mt-[0.1015625rem] touch:mt-[0.0390625rem]"
        disabled={disabled}
        id={id}
        onCheckedChange={handleChange}
      />
      <FieldLabel className="text-pretty" htmlFor={id}>
        {label}
      </FieldLabel>
    </Field>
  );
}

function requestControlProps(online: boolean, blocked: boolean) {
  if (!online) {
    return connectionControlProps(online);
  }
  return blocked
    ? { "aria-describedby": BLOCKED_REASON_ID, "aria-disabled": true as const }
    : {};
}

function refusedForNow(outcome: RequestOutcome): boolean {
  return outcome?.kind === "refused" && outcome.repeatsNow;
}

function RequestFeedback({
  blockedText,
  outcome,
}: {
  blockedText: string | null;
  outcome: RequestOutcome;
}) {
  return (
    <>
      {outcome?.kind === "done" ? (
        <StatusLine id={BLOCKED_REASON_ID}>{REQUEST_DONE_TEXT}</StatusLine>
      ) : null}
      {blockedText ? (
        <p className={SUPPORT_CLASS} id={BLOCKED_REASON_ID}>
          {blockedText}
        </p>
      ) : null}
      {outcome?.kind === "refused" ? (
        <ResultAlert
          id={refusedForNow(outcome) ? BLOCKED_REASON_ID : undefined}
          tone="error"
        >
          {outcome.text}
        </ResultAlert>
      ) : null}
    </>
  );
}

interface RequestCardProps {
  add: (item: DataExportItem) => void;
  online: boolean;
  outcome: RequestOutcome;
  preparing: boolean;
  request: DataExportCalls["request"];
  requestRefusal: DataExportCalls["requestRefusal"];
  setOutcome: (outcome: RequestOutcome) => void;
}

function RequestCard({
  add,
  online,
  outcome,
  preparing,
  request,
  requestRefusal,
  setOutcome,
}: RequestCardProps) {
  const [formats, setFormats] = useState<ReadonlySet<ExportFormat>>(
    () => new Set(DEFAULT_EXPORT_FORMATS)
  );
  const [formatsError, setFormatsError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // a second click lands before React draws the disabled button
  const sendingRef = useRef(false);
  const requestButton = useRef<HTMLButtonElement>(null);
  const focusAfterSend = useRef(false);
  const refused = refusedForNow(outcome);
  // the server keeps one copy in flight: while the list shows one, asking again would only be refused
  const blocked = preparing || refused;
  // right after the request the confirmation already says why the button is off, and carries the describedby id
  const blockedText =
    preparing && !refused && outcome?.kind !== "done"
      ? ALREADY_RUNNING_TEXT
      : null;

  const toggle = useCallback((value: ExportFormat, checked: boolean) => {
    setFormats((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(value);
      } else {
        next.delete(value);
      }
      return next;
    });
    setFormatsError(null);
  }, []);

  // the browser drops the focus from a button that turns off under it, and nobody gives it back: once the request has an
  // answer and the button is on again (or aria-disabled, which keeps the focus and has its reason in aria-describedby),
  // it returns there unless the person already went to another control
  useEffect(() => {
    if (sending || !focusAfterSend.current) {
      return;
    }
    focusAfterSend.current = false;
    if (focusIsLost()) {
      requestButton.current?.focus({ preventScroll: true });
    }
  }, [sending]);

  const send = useCallback(async () => {
    if (!online || sendingRef.current || blocked) {
      return;
    }
    const chosen = orderedFormats(formats);
    const problem = formatsProblem(chosen);
    setFormatsError(problem);
    if (problem) {
      return;
    }
    sendingRef.current = true;
    focusAfterSend.current = true;
    setSending(true);
    setOutcome(null);
    try {
      const { id } = await request(chosen);
      add({
        errorCode: null,
        expiresAt: null,
        files: [],
        formats: chosen,
        id,
        requestedAt: new Date().toISOString(),
        status: "requested",
      });
      setOutcome({ kind: "done" });
    } catch (error) {
      // never sent again from here: an unconfirmed request may exist, and Atualizar shows it
      setOutcome({ kind: "refused", ...requestRefusal(error) });
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }, [add, blocked, formats, online, request, requestRefusal, setOutcome]);

  const handleRequest = useCallback(() => {
    send().catch(() => undefined);
  }, [send]);

  return (
    <Block aria-labelledby={REQUEST_TITLE_ID}>
      <BlockHeader id={REQUEST_TITLE_ID} level={3} title={REQUEST_TITLE} />
      <BlockPanel className="gap-4">
        <p className={cn(SUPPORT_CLASS, "text-pretty")}>
          {EXPORT_SUPPORT_TEXT}
        </p>
        <ResultAlert tone="warning">{EXPORT_PERSONAL_DATA_TEXT}</ResultAlert>
        <FieldSet
          aria-describedby={formatsError ? FORMATS_ERROR_ID : undefined}
          className="gap-3 touch:gap-6"
        >
          <legend className="sr-only">Formatos</legend>
          {EXPORT_FORMAT_OPTIONS.map((option) => (
            <FormatChoice
              checked={formats.has(option.value)}
              disabled={sending}
              key={option.value}
              label={option.label}
              onToggle={toggle}
              value={option.value}
            />
          ))}
          <FieldError id={FORMATS_ERROR_ID}>{formatsError}</FieldError>
        </FieldSet>
        <div className="grid justify-items-start gap-3">
          <Button
            aria-busy={sending}
            // on a phone a large font does not fit the label in one line, and it would be cut at the edge of the card
            className="max-md:h-auto max-md:min-h-ctl-xl max-md:w-full max-md:whitespace-normal max-md:py-1 max-md:text-center"
            disabled={sending}
            onClick={handleRequest}
            ref={requestButton}
            size="xl"
            {...requestControlProps(online, blocked)}
          >
            Pedir cópia dos dados
          </Button>
          <RequestFeedback blockedText={blockedText} outcome={outcome} />
        </div>
      </BlockPanel>
    </Block>
  );
}

function RequestClosedCard({ text }: { text: string }) {
  return (
    <Block aria-labelledby={REQUEST_TITLE_ID}>
      <BlockHeader id={REQUEST_TITLE_ID} level={3} title={REQUEST_TITLE} />
      <BlockPanel>
        <p>{text}</p>
      </BlockPanel>
    </Block>
  );
}

export interface DataExportCardsProps {
  calls: DataExportCalls;
  fileHref: (exportId: string, ordinal: number) => string;
  online: boolean;
  requestClosedText?: string | null;
  timeZone: string;
}

export function DataExportCards({
  calls,
  fileHref,
  online,
  requestClosedText = null,
  timeZone,
}: DataExportCardsProps) {
  const list = useExportList(calls);
  const [outcome, setOutcome] = useState<RequestOutcome>(null);

  const now = useNow(CLOCK_TICK_MS).getTime();
  const preparing = (list.exports ?? []).some(
    (item) => exportView(item, now, timeZone).kind === "preparing"
  );

  // a copy ready when the screen opens comes first: it is what the person came for. Decided in the render where the
  // first read ends, so there is no frame with the old order, and by that read only (one that fails keeps the order on
  // screen), so "Atualizar" never moves the list from under the pointer
  const [copiesFirst, setCopiesFirst] = useState<boolean | null>(null);
  if (
    copiesFirst === null &&
    (list.exports !== null || list.loadError !== null)
  ) {
    setCopiesFirst(
      (list.exports ?? []).some(
        (item) => exportView(item, now, timeZone).kind === "ready"
      )
    );
  }

  const { load } = list;
  const refresh = useCallback(() => {
    load()
      .then((read) => {
        if (read) {
          setOutcome(null);
        }
      })
      .catch(() => undefined);
  }, [load]);

  const request =
    requestClosedText === null ? (
      <RequestCard
        add={list.add}
        key="request"
        online={online}
        outcome={outcome}
        preparing={preparing}
        request={calls.request}
        requestRefusal={calls.requestRefusal}
        setOutcome={setOutcome}
      />
    ) : (
      <RequestClosedCard key="request" text={requestClosedText} />
    );
  const copies = (
    <DataExportList
      exports={list.exports}
      failedReads={list.failedReads}
      fileHref={fileHref}
      key="copies"
      loadError={list.loadError}
      now={now}
      online={online}
      onRefresh={refresh}
      refreshing={list.refreshing}
      timeZone={timeZone}
    />
  );
  // keyed, so changing sides draws neither block again: the chosen formats and the list stay, and React gives the focus
  // back to a control it had to move
  return copiesFirst === true ? [copies, request] : [request, copies];
}
