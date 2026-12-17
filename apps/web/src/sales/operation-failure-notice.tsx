import CircleAlertIcon from "lucide-react/dist/esm/icons/circle-alert";
import { useEffect, useRef } from "react";
import { Alert, AlertDescription } from "@/ui/alert";
import { Button } from "@/ui/button";
import { ResultAlert } from "@/ui/result-notice";
import { escapeKeeps } from "../lib/escape-keeps";
import { focusIsLost, focusLater } from "../lib/focus";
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
function focusIsLostInDialog(notice: HTMLElement): boolean {
  const active = document.activeElement;
  if (focusIsLost() || !active) {
    return true;
  }
  const dialog = notice.closest("[role='dialog']");
  return active === dialog || !dialog?.contains(active);
}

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
  // a dialog opened again over a failure that was already there is not a new failure: its initial focus stays
  const taken = useRef(failure);
  // The confirm button is off while the command runs, so the focus falls to the page. A refusal or a doubt takes it
  // here, unless the person already went to another control; each new failure moves it, the same sentence twice
  // included, and the toggles of the discard (same failure) do not.
  useEffect(() => {
    if (failure === null || failure === taken.current) {
      return;
    }
    taken.current = failure;
    focusLater(() => {
      const alert = noticeRef.current;
      if (alert && focusIsLostInDialog(alert)) {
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
      onKeyDown={escapeKeeps(confirming, onDiscardCancel)}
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
              que já tenha sido feito. Depois de descartar, a venda aparece
              atualizada para você conferir.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button onClick={onDiscardCancel} type="button" variant="outline">
                Manter tentativa
              </Button>
              <Button
                className="h-auto min-h-ctl-md whitespace-normal py-1.5"
                onClick={onDiscardConfirm}
                type="button"
                variant="destructive"
              >
                Descartar tentativa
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
