import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import { useEffect, useRef } from "react";
import { Alert, AlertDescription } from "@/ui/alert";
import { Button } from "@/ui/button";
import { ResultAlert } from "@/ui/result-notice";
import { focusLater } from "../lib/focus";
import type {
  OperationFailure,
  OperationSubmission,
} from "./sale-cancellation-model";

function failureOf(submission: OperationSubmission): OperationFailure | null {
  return submission.phase === "failed" || submission.phase === "locked"
    ? submission.failure
    : null;
}

/** The focus fell with a control that went off, or sits on the dialog itself: no other control of the dialog has it. */
function focusIsLost(notice: HTMLElement): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) {
    return true;
  }
  const dialog = notice.closest("[role='dialog']");
  return (
    active === dialog ||
    !dialog?.contains(active) ||
    active.matches(":disabled")
  );
}

/* A failure the notice already took the focus for: a dialog opened again over the same failure keeps its initial focus. */
const focused = new WeakSet<OperationFailure>();

interface OperationFailureNoticeProps {
  onDiscardCancel: () => void;
  onDiscardConfirm: () => void;
  onDiscardRequest: () => void;
  submission: OperationSubmission;
  /** Bold warning, e.g. "O cancelamento pode já ter sido registrado." */
  warning: string;
}

/**
 * Shows a failed or locked operation and the actions allowed for it. A locked
 * operation may already be registered, so discarding needs a second step.
 */
export function OperationFailureNotice({
  onDiscardCancel,
  onDiscardConfirm,
  onDiscardRequest,
  submission,
  warning,
}: OperationFailureNoticeProps) {
  const noticeRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<HTMLButtonElement>(null);
  const failure = failureOf(submission);
  // The confirm button is off while the command runs, so the focus falls to the page. A refusal or a doubt takes it
  // here, unless the person already went to another control; each new failure moves it, the same sentence twice
  // included, and the toggles of the discard (same failure) do not.
  useEffect(() => {
    if (failure === null || focused.has(failure)) {
      return;
    }
    focused.add(failure);
    focusLater(() => {
      const alert = noticeRef.current;
      if (alert && !alert.closest("[data-closed]") && focusIsLost(alert)) {
        alert.focus();
      }
    });
  }, [failure]);
  const confirming =
    submission.phase === "locked" && submission.confirmingDiscard;
  const wasConfirming = useRef(confirming);
  // the button that was touched leaves with its step: the question takes the focus, never the destructive button, so a
  // repeated Enter cannot discard; on the way back the focus returns to the button that asked
  useEffect(() => {
    if (wasConfirming.current === confirming) {
      return;
    }
    wasConfirming.current = confirming;
    focusLater(() =>
      (confirming ? noticeRef.current : requestRef.current)?.focus()
    );
  }, [confirming]);
  if (submission.phase === "failed") {
    return (
      <ResultAlert ref={noticeRef} tone="error">
        {submission.failure.message}
      </ResultAlert>
    );
  }
  if (submission.phase !== "locked") {
    return null;
  }
  return (
    <Alert
      className="focus-ring"
      ref={noticeRef}
      tabIndex={-1}
      variant="destructive"
    >
      <CircleAlertIcon aria-hidden="true" />
      <AlertDescription stacked>
        <p>{submission.failure.message}</p>
        {submission.confirmingDiscard ? (
          <>
            <p>
              <strong>{warning}</strong> Descartar esta tentativa não desfaz o
              que já tenha sido feito. Depois de descartar, recarregue a venda
              para conferir o estado.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button
                className="h-auto min-h-ctl-md whitespace-normal py-1.5"
                onClick={onDiscardConfirm}
                type="button"
                variant="destructive"
              >
                Descartar tentativa
              </Button>
              <Button onClick={onDiscardCancel} type="button" variant="outline">
                Manter tentativa
              </Button>
            </div>
          </>
        ) : (
          <Button
            onClick={onDiscardRequest}
            ref={requestRef}
            type="button"
            variant="outline"
          >
            Descartar esta tentativa
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}
