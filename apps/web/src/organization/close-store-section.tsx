import { LEGAL_PATHS } from "@polaris/domain/legal/legal-documents";
import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import {
  type ChangeEvent,
  type FormEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Alert, AlertDescription } from "@/ui/alert";
import { Block, BlockHeader, BlockPanel } from "@/ui/block";
import { Button } from "@/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogForm,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/ui/field";
import { Input } from "@/ui/input";
import { NewTabHint } from "@/ui/new-tab-hint";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { SUPPORT_CLASS } from "@/ui/title-class";
import {
  ConnectionRequiredDialogNotice,
  connectionControlProps,
  connectionDialogReasonId,
} from "../app-shell/connection-required-notice";
import { useConnectionOnline } from "../lib/browser-connection";
import { closedStorePath } from "../lib/closed-store-path";
import { useCurrentOrganization } from "../lib/current-organization";
import { focusIsLost } from "../lib/focus";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import {
  CLOSE_BACK_BUTTON,
  CLOSE_CONFIRM_BUTTON,
  CLOSE_OPEN_BUTTON,
  CLOSE_SECTION_TEXT,
  CLOSE_SECTION_TITLE,
  CLOSE_SENDING_BUTTON,
  CLOSE_WARNINGS_INTRO,
  type CloseGate,
  type CloseRefusal,
  type ClosureRenewal,
  closeDialogTitle,
  closeGate,
  closeRefusal,
  closureWarnings,
  CONFIRMATION_LABEL_LEAD,
  NAME_MISSING_TEXT,
  OTHER_DEVICES_TEXT,
  QUEUE_UNREADABLE_TEXT,
  type QueueState,
  queueNotice,
} from "./closure-model";
import { useDeviceQueue } from "./use-device-queue";
import { TextLink } from "@/ui/text-link";

const SECTION_TITLE_ID = "close-store-title";
const FIELD_ID = "close-store-name";
const GATE_REASON_ID = "close-store-reason";
const QUEUE_ID = "close-store-queue";
const QUEUE_UNREADABLE_ID = "close-store-queue-unreadable";

function Warnings({
  billingSelfService,
  renewal,
}: {
  billingSelfService: boolean;
  renewal: ClosureRenewal;
}) {
  return (
    <div className="grid gap-2">
      <p className="font-medium">{CLOSE_WARNINGS_INTRO}</p>
      <ul className="m-0 grid list-disc gap-1.5 pl-5">
        {closureWarnings(billingSelfService, renewal).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p>
        <TextLink
          href={LEGAL_PATHS.terms}
          rel="noopener noreferrer"
          target="_blank"
        >
          Leia os Termos de Uso
          <NewTabHint />
        </TextLink>
      </p>
    </div>
  );
}

interface QueueLinesProps {
  onRetry: () => void;
  queue: QueueState;
  rereading: boolean;
}

function QueueLines({ onRetry, queue, rereading }: QueueLinesProps) {
  const notice = queueNotice(queue);
  return (
    <div className="grid gap-2" id={QUEUE_ID}>
      {queue.kind === "unreadable" ? (
        <ReadErrorNotice
          busy={rereading}
          message={QUEUE_UNREADABLE_TEXT}
          messageId={QUEUE_UNREADABLE_ID}
          onRetry={onRetry}
        />
      ) : null}
      {queue.kind !== "unreadable" && notice.lines.length > 0 ? (
        <Alert role="status" variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription>
            {notice.lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </AlertDescription>
        </Alert>
      ) : null}
      <p className={SUPPORT_CLASS}>{OTHER_DEVICES_TEXT}</p>
    </div>
  );
}

function RefusalAlert({
  refusal,
  refusalRef,
}: {
  refusal: CloseRefusal;
  refusalRef: RefObject<HTMLDivElement | null>;
}) {
  return (
    <Alert
      className="focus-ring"
      ref={refusalRef}
      role="alert"
      tabIndex={-1}
      variant="destructive"
    >
      <CircleAlertIcon aria-hidden="true" />
      <AlertDescription>
        {refusal.text}
        {refusal.panelLink ? (
          <>
            {" "}
            <TextLink
              className="whitespace-nowrap"
              href={closedStorePath()}
              inline
            >
              Ver a loja encerrada
            </TextLink>
          </>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

const REASON_ID: Readonly<Record<"name" | "queue", string>> = {
  name: GATE_REASON_ID,
  queue: QUEUE_ID,
};

function confirmProps(gate: CloseGate, sending: boolean, queue: QueueState) {
  if (gate.reason === "connection") {
    return connectionControlProps(false, connectionDialogReasonId);
  }
  if (sending || gate.reason === null) {
    return {};
  }
  const unreadable = gate.reason === "queue" && queue.kind === "unreadable";
  return {
    "aria-describedby": unreadable
      ? QUEUE_UNREADABLE_ID
      : REASON_ID[gate.reason],
    "aria-disabled": true as const,
  };
}

/**
 * The server's positive answer that the store has no renewal, asked each time the dialog opens. Until it answers,
 * and when it fails, the dialog says what it said before the question existed.
 */
function useClosureRenewal(
  organizationId: string,
  open: boolean,
  billingSelfService: boolean
) {
  const [renewal, setRenewal] = useState<ClosureRenewal>("unknown_or_present");
  useEffect(() => {
    setRenewal("unknown_or_present");
    if (!(open && billingSelfService)) {
      return;
    }
    let current = true;
    const ask = async () => {
      try {
        const facts = await readWithRetry(
          (signal) =>
            orpcClient.organization.closureFacts(
              { organizationId },
              { signal }
            ),
          { isCurrent: () => current }
        );
        if (current) {
          setRenewal(facts.renewal);
        }
      } catch {
        // unknown: the dialog keeps the line
      }
    };
    ask().catch(() => undefined);
    return () => {
      current = false;
    };
  }, [billingSelfService, open, organizationId]);
  return renewal;
}

interface CloseDialogProps {
  billingSelfService: boolean;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  organizationId: string;
  storeName: string;
}

function CloseDialog({
  billingSelfService,
  onOpenChange,
  open,
  organizationId,
  storeName,
}: CloseDialogProps) {
  const online = useConnectionOnline();
  const [attempt, setAttempt] = useState(0);
  const [rereading, setRereading] = useState(false);
  const queue = useDeviceQueue(organizationId, open, attempt);
  const renewal = useClosureRenewal(organizationId, open, billingSelfService);
  const [typed, setTyped] = useState("");
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<CloseRefusal | null>(null);
  // a second tap lands before React draws the disabled button
  const sendingRef = useRef(false);
  const refusalRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const rereadAskedRef = useRef<boolean>(false);
  const gate = closeGate({ online, queue, storeName, typed });

  // Each refusal is a new object, so a second one with the same text lands here again. The effect runs after the commit
  // that switched the controls back on, and the focus goes to the notice, never to the confirm button: a repeated Enter
  // must not send the closure again.
  useEffect(() => {
    if (refusal) {
      refusalRef.current?.focus();
    }
  }, [refusal]);

  useEffect(() => {
    if (!open) {
      rereadAskedRef.current = false;
      setAttempt(0);
      setRereading(false);
    }
  }, [open]);

  // A read the person asked for ended: the button stays where it is when it failed again; when it worked the notice
  // is gone and, unless the person already went to another control, the dialog's title takes the focus.
  useEffect(() => {
    if (!rereadAskedRef.current) {
      return;
    }
    rereadAskedRef.current = false;
    setRereading(false);
    if (queue.kind !== "unreadable" && focusIsLost()) {
      titleRef.current?.focus();
    }
  }, [queue]);

  const handleReread = useCallback(() => {
    if (rereadAskedRef.current) {
      return;
    }
    rereadAskedRef.current = true;
    setRereading(true);
    setAttempt((before) => before + 1);
  }, []);

  const handleTyped = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    setTyped(event.target.value);
    setRefusal(null);
  }, []);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (!(next || sendingRef.current)) {
        setTyped("");
        setRefusal(null);
      }
      if (next || !sendingRef.current) {
        onOpenChange(next);
      }
    },
    [onOpenChange]
  );

  const send = useCallback(async () => {
    if (!gate.enabled || sendingRef.current) {
      return;
    }
    sendingRef.current = true;
    setSending(true);
    setRefusal(null);
    try {
      await orpcClient.organization.requestClosure({
        confirmation: typed,
        organizationId,
      });
      // a new page: the store no longer opens, and the step back of the dialog's entry is left behind
      window.location.replace(
        closedStorePath({ justClosed: true, storeId: organizationId })
      );
    } catch (error) {
      setRefusal(closeRefusal(error));
      sendingRef.current = false;
      setSending(false);
    }
  }, [gate.enabled, organizationId, typed]);

  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      send().catch(() => undefined);
    },
    [send]
  );

  const handleBack = useCallback(
    () => handleOpenChange(false),
    [handleOpenChange]
  );

  return (
    <Dialog disablePointerDismissal onOpenChange={handleOpenChange} open={open}>
      <DialogContent layout="form" showCloseButton={!sending}>
        <DialogForm onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="focus-ring" ref={titleRef} tabIndex={-1}>
              {closeDialogTitle(storeName)}
            </DialogTitle>
          </DialogHeader>
          <DialogBody>
            <Warnings
              billingSelfService={billingSelfService}
              renewal={renewal}
            />
            <QueueLines
              onRetry={handleReread}
              queue={queue}
              rereading={rereading}
            />
            <Field>
              <FieldLabel htmlFor={FIELD_ID}>
                <span>
                  {CONFIRMATION_LABEL_LEAD}{" "}
                  <span className="inline-block max-w-full [overflow-wrap:anywhere]">
                    {storeName}
                  </span>
                </span>
              </FieldLabel>
              <Input
                aria-describedby={
                  gate.reason === "name" ? GATE_REASON_ID : undefined
                }
                autoCapitalize="off"
                autoComplete="off"
                disabled={sending}
                id={FIELD_ID}
                onChange={handleTyped}
                spellCheck={false}
                value={typed}
              />
              {gate.reason === "name" ? (
                <FieldDescription id={GATE_REASON_ID}>
                  {NAME_MISSING_TEXT}
                </FieldDescription>
              ) : null}
            </Field>
            {refusal ? (
              <RefusalAlert refusal={refusal} refusalRef={refusalRef} />
            ) : null}
          </DialogBody>
          <ConnectionRequiredDialogNotice online={online} />
          <DialogFooter>
            <Button
              disabled={sending}
              onClick={handleBack}
              size="xl"
              type="button"
              variant="outline"
            >
              {CLOSE_BACK_BUTTON}
            </Button>
            <Button
              aria-busy={sending}
              disabled={sending}
              size="xl"
              type="submit"
              variant="destructive"
              {...confirmProps(gate, sending, queue)}
            >
              {sending ? CLOSE_SENDING_BUTTON : CLOSE_CONFIRM_BUTTON}
            </Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
}

export function CloseStoreSection() {
  const { billingSelfService, organization, organizationId } =
    useCurrentOrganization();
  const online = useConnectionOnline();
  const [open, setOpen] = useState(false);

  const handleOpen = useCallback(() => {
    if (online) {
      setOpen(true);
    }
  }, [online]);

  return (
    <Block aria-labelledby={SECTION_TITLE_ID}>
      <BlockHeader
        id={SECTION_TITLE_ID}
        level={3}
        title={CLOSE_SECTION_TITLE}
      />
      <BlockPanel className="items-start">
        <p className={SUPPORT_CLASS}>{CLOSE_SECTION_TEXT}</p>
        <Button
          onClick={handleOpen}
          variant="outline"
          {...connectionControlProps(online)}
        >
          {CLOSE_OPEN_BUTTON}
        </Button>
      </BlockPanel>
      <CloseDialog
        billingSelfService={billingSelfService}
        onOpenChange={setOpen}
        open={open}
        organizationId={organizationId}
        storeName={organization.name}
      />
    </Block>
  );
}
