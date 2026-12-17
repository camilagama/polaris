import {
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
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";
import { ReadErrorNotice } from "@/ui/read-error-notice";
import { ResultAlert } from "@/ui/result-notice";
import { focusIsLost } from "../lib/focus";
import { NoSessionForDiscardError } from "../offline/runtime/offline-runtime";
import { useOfflineRuntime } from "../offline/runtime/runtime-context";
import {
  type ClosedQueue,
  DISCARD_BACK,
  DISCARD_BUTTON,
  DISCARD_CONFIRM,
  DISCARD_DONE_TEXT,
  DISCARD_NO_SESSION_TEXT,
  DISCARD_SENDING,
  DISCARD_UNREAD_TEXT,
  type DiscardOutcome,
  discardBody,
  discardTitle,
  emptyKinds,
  leftText,
  outcomeOf,
  QUEUE_EMPTY_TEXT,
  QUEUE_SECTION_TITLE,
  type QueueView,
  queueView,
} from "./closed-queue-model";
import type { ClosedStore } from "./closed-store-model";
import { QUEUE_UNREADABLE_TEXT } from "./closure-model";
import { readClosedQueueOnDisk } from "./use-device-queue";

const TITLE_ID = "closed-queue-title";
const NONE: ClosedQueue = {
  counts: { pending: 0, rejected: 0, sending: 0 },
  kind: "counted",
  kinds: emptyKinds(),
};

/** The queue of this store on this device, read from the disk (no call of its own to the server's data). */
function useClosedQueue(organizationId: string) {
  const runtime = useOfflineRuntime();
  const [queue, setQueue] = useState<ClosedQueue>(
    runtime ? { kind: "unknown" } : NONE
  );
  const [outcome, setOutcome] = useState<DiscardOutcome | null>(null);
  const [pending, setPending] = useState(false);
  const [rereading, setRereading] = useState(false);
  const [emptyOnReread, setEmptyOnReread] = useState(false);
  const [rereadDone, setRereadDone] = useState(0);
  const sending = useRef(false);
  const rereadAsked = useRef(false);
  const outcomeRef = useRef<DiscardOutcome | null>(null);
  outcomeRef.current = outcome;

  const read = useCallback(async (): Promise<ClosedQueue> => {
    if (!runtime) {
      return NONE;
    }
    try {
      return await readClosedQueueOnDisk(
        await runtime.logoutWorkspaces(),
        organizationId
      );
    } catch {
      return { kind: "unreadable" };
    }
  }, [organizationId, runtime]);

  useEffect(() => {
    let current = true;
    read()
      .then((state) => {
        if (current) {
          setQueue(state);
        }
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [read]);

  const discard = useCallback(async () => {
    if (!runtime || sending.current) {
      return;
    }
    sending.current = true;
    setPending(true);
    try {
      await runtime.discardClosedQueue(organizationId);
    } catch (error) {
      if (error instanceof NoSessionForDiscardError) {
        setOutcome({ kind: "no_session" });
        sending.current = false;
        setPending(false);
        return;
      }
      // the answer is what the disk says afterwards, not whether the call threw
    }
    const after = await read();
    setQueue(after);
    setOutcome(outcomeOf(after));
    sending.current = false;
    setPending(false);
  }, [organizationId, read, runtime]);

  const reread = useCallback(async () => {
    if (!runtime || sending.current || rereadAsked.current) {
      return;
    }
    rereadAsked.current = true;
    setRereading(true);
    const after = await read();
    const result = outcomeOf(after);
    setQueue(after);
    if (outcomeRef.current?.kind === "unread") {
      setOutcome(result);
    } else if (!outcomeRef.current && result.kind === "done") {
      setEmptyOnReread(true);
    }
    rereadAsked.current = false;
    setRereading(false);
    setRereadDone((count) => count + 1);
  }, [read, runtime]);

  return {
    discard,
    emptyOnReread,
    outcome,
    pending,
    queue,
    reread,
    rereadDone,
    rereading,
  };
}

interface DiscardDialogProps {
  finalFocus: RefObject<HTMLElement | null> | undefined;
  onBack: () => void;
  onConfirm: () => void;
  open: boolean;
  pending: boolean;
  queue: Extract<ClosedQueue, { kind: "counted" }>;
  total: number;
}

function DiscardDialog({
  finalFocus,
  onBack,
  onConfirm,
  open,
  pending,
  queue,
  total,
}: DiscardDialogProps) {
  const backRef = useRef<HTMLButtonElement>(null);
  const guarded = useCallback(
    (next: boolean) => {
      if (!(next || pending)) {
        onBack();
      }
    },
    [onBack, pending]
  );
  return (
    <Dialog disablePointerDismissal onOpenChange={guarded} open={open}>
      <DialogContent
        finalFocus={finalFocus}
        initialFocus={backRef}
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle>{discardTitle(total)}</DialogTitle>
          <DialogDescription>{discardBody(queue.kinds)}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            aria-disabled={pending || undefined}
            onClick={pending ? undefined : onBack}
            ref={backRef}
            type="button"
            variant="outline"
          >
            {DISCARD_BACK}
          </Button>
          <Button
            aria-busy={pending}
            aria-disabled={pending || undefined}
            onClick={pending ? undefined : onConfirm}
            type="button"
            variant="destructive"
          >
            {pending ? DISCARD_SENDING : DISCARD_CONFIRM}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One notice for a queue nobody could read: the discard's when there was one, the queue's otherwise. */
function unreadMessageOf(
  outcome: DiscardOutcome | null,
  view: QueueView["kind"]
): string | null {
  if (outcome?.kind === "unread") {
    return DISCARD_UNREAD_TEXT;
  }
  return !outcome && view === "unreadable" ? QUEUE_UNREADABLE_TEXT : null;
}

function failureText(
  outcome: Exclude<DiscardOutcome, { kind: "done" | "unread" }>
) {
  return outcome.kind === "left"
    ? leftText(outcome.remaining)
    : DISCARD_NO_SESSION_TEXT;
}

function OutcomeNotice({
  outcome,
}: {
  outcome: Exclude<DiscardOutcome, { kind: "unread" }>;
}) {
  if (outcome.kind === "done") {
    return (
      <Alert role="status">
        <AlertDescription className="text-foreground">
          {DISCARD_DONE_TEXT}
        </AlertDescription>
      </Alert>
    );
  }
  return <ResultAlert tone="error">{failureText(outcome)}</ResultAlert>;
}

/**
 * "Neste aparelho": what this device still holds for the closed store. It only offers the discard once the undo is
 * over, never discards by itself, and says "descartadas" only after reading the queue again and finding it empty.
 */
export function ClosedQueueSection({ store }: { store: ClosedStore }) {
  const {
    discard,
    emptyOnReread,
    outcome,
    pending,
    queue,
    reread,
    rereadDone,
    rereading,
  } = useClosedQueue(store.id);
  const [dialog, setDialog] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const view = queueView(queue, store);

  const open = useCallback(() => setDialog(true), []);
  const back = useCallback(() => setDialog(false), []);
  const confirm = useCallback(() => {
    discard()
      .catch(() => undefined)
      .finally(() => setDialog(false));
  }, [discard]);

  const unreadMessage = unreadMessageOf(outcome, view.kind);
  const askedReread = useRef(false);
  const handleReread = useCallback(() => {
    askedReread.current = true;
    reread().catch(() => undefined);
  }, [reread]);

  useEffect(() => {
    if (outcome && !askedReread.current) {
      titleRef.current?.focus();
    }
  }, [outcome]);

  // A read the person asked for ended: when it failed again the button keeps the focus; when it worked the notice is
  // gone and, unless the person already went to another control, the block's title takes it.
  useEffect(() => {
    if (rereadDone === 0 || !askedReread.current) {
      return;
    }
    askedReread.current = false;
    if (unreadMessage === null && focusIsLost()) {
      titleRef.current?.focus();
    }
  }, [rereadDone, unreadMessage]);

  const showsEmpty = view.kind === "hidden" && !outcome && emptyOnReread;
  if (view.kind === "hidden" && !outcome && !showsEmpty) {
    return null;
  }
  return (
    <Block aria-labelledby={TITLE_ID}>
      <BlockHeader
        id={TITLE_ID}
        title={QUEUE_SECTION_TITLE}
        titleRef={titleRef}
      />
      <BlockPanel className="items-start">
        {unreadMessage === null ? null : (
          <ReadErrorNotice
            busy={rereading}
            message={unreadMessage}
            onRetry={handleReread}
          />
        )}
        {outcome && outcome.kind !== "unread" ? (
          <OutcomeNotice outcome={outcome} />
        ) : null}
        {showsEmpty ? <p role="status">{QUEUE_EMPTY_TEXT}</p> : null}
        {view.kind === "hidden" || unreadMessage !== null ? null : (
          <p
            className={
              view.kind === "reading" || view.kind === "unreadable"
                ? "text-muted-foreground"
                : undefined
            }
            role={view.kind === "reading" ? "status" : undefined}
          >
            {view.text}
          </p>
        )}
        {view.kind === "after" && queue.kind === "counted" ? (
          <>
            <Button className="max-md:w-full" onClick={open} variant="outline">
              {DISCARD_BUTTON}
            </Button>
            <DiscardDialog
              finalFocus={outcome ? titleRef : undefined}
              onBack={back}
              onConfirm={confirm}
              open={dialog}
              pending={pending}
              queue={queue}
              total={view.total}
            />
          </>
        ) : null}
      </BlockPanel>
    </Block>
  );
}
