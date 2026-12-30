import { Button } from "@/ui/button";
import { useStepClicks } from "@/ui/use-step-clicks";
import {
  connectionControlProps,
  connectionDialogReasonId,
} from "../app-shell/connection-required-notice";

interface OperationActionsProps {
  closeLabel: string;
  /** The last step: the review, or the locked attempt. */
  confirming: boolean;
  confirmLabel: string;
  /**
   * Cancelling is destructive; registering a return is the main action. A retry only resends the same command
   * (safe), so its confirm is the main action too: the destructive one is "discard", in the notice.
   */
  destructive: boolean;
  locked: boolean;
  onBack: () => void;
  onClose: () => void;
  onConfirm: () => void;
  onReview: () => void;
  /** Without a connection the confirm, which writes on the server, is off and reads why; the other buttons stay. */
  online: boolean;
  /** The attempt is locked on an unknown outcome and the confirm sends the same command again. */
  retrying: boolean;
  reviewLabel: string;
  submitting: boolean;
}

/**
 * The buttons of a cancellation or of a return, secondary first and main last, so the form footer stacks them
 * with the main one on top on a phone: close and review while editing; back and confirm on the last step. A
 * destructive button exists only on that last step (auditoria v5.1, rule 1).
 */
export function OperationActions({
  closeLabel,
  confirmLabel,
  confirming,
  destructive,
  locked,
  onBack,
  onClose,
  onConfirm,
  onReview,
  online,
  retrying,
  reviewLabel,
  submitting,
}: OperationActionsProps) {
  const { changingStep, onPurpose } = useStepClicks();
  if (confirming) {
    return (
      <>
        {locked ? null : (
          <Button
            {...changingStep(onBack)}
            size="xl"
            type="button"
            variant="ghost"
          >
            Voltar
          </Button>
        )}
        <Button
          {...onPurpose(online ? onConfirm : undefined)}
          {...connectionControlProps(online, connectionDialogReasonId)}
          disabled={submitting}
          size="xl"
          type="button"
          variant={destructive && !retrying ? "destructive" : "default"}
        >
          {confirmLabel}
        </Button>
      </>
    );
  }
  return (
    <>
      <Button {...onPurpose(onClose)} size="xl" type="button" variant="ghost">
        {closeLabel}
      </Button>
      <Button {...changingStep(onReview)} size="xl" type="button">
        {reviewLabel}
      </Button>
    </>
  );
}
