import { type MouseEvent, type PointerEvent, useRef } from "react";
import { Button } from "@/ui/button";

/** Two taps closer than this are one double tap. */
const DOUBLE_TAP_MS = 500;

/**
 * A change of step puts another button where the pressed one was, so the second click of a double click, or the
 * second tap of a double tap, would press a button nobody has read. `changingStep` goes on the buttons that change the
 * step, `onPurpose` on the ones that take their place. A mouse is judged by the click count (`detail`); a finger or a
 * pen only by the time since the change, because Android Chrome may count a second tap as 1 and iOS may count 2 on a
 * tap made seconds after a double tap. Both kinds of button note the pointer: the second tap may touch the old button
 * and only click after the new one is there. A keyboard click has `detail` 0 and always passes.
 */
function useStepClicks() {
  const changedAt = useRef(Number.NEGATIVE_INFINITY);
  const direct = useRef<boolean>(false);
  const onPointerDown = (event: PointerEvent) => {
    direct.current = event.pointerType !== "mouse";
  };
  return {
    changingStep: (action: () => void) => ({
      onClick: (event: MouseEvent) => {
        changedAt.current = event.timeStamp;
        action();
      },
      onPointerDown,
    }),
    onPurpose: (action: () => void) => ({
      onClick: (event: MouseEvent) => {
        const repeated = direct.current
          ? event.timeStamp - changedAt.current < DOUBLE_TAP_MS
          : event.detail > 1;
        if (event.detail === 0 || !repeated) {
          action();
        }
      },
      onPointerDown,
    }),
  };
}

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
          {...onPurpose(onConfirm)}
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
