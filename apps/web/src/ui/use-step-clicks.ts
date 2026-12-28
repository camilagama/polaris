import {
  type MouseEvent,
  type PointerEvent,
  useLayoutEffect,
  useRef,
} from "react";

/** Two taps closer than this are one double tap. */
const DOUBLE_TAP_MS = 500;

/**
 * A change of step puts another button where the pressed one was, so the second click of a double click, or the
 * second tap of a double tap, would press a button nobody has read. `changingStep` goes on the buttons that change the
 * step, `onPurpose` on the ones that take their place; a repeated click on the latter does nothing, not even the submit
 * of its form. A mouse is judged by the click count (`detail`); a finger or a pen only by the time since the change,
 * because Android Chrome may count a second tap as 1 and iOS may count 2 on a tap made seconds after a double tap.
 * Both kinds of button note the pointer: the second tap may touch the old button and only click after the new one is
 * there. A keyboard click has `detail` 0 and always passes.
 *
 * `newStep`: the component that calls is itself the step that arrives, and the pressed button belonged to another one.
 * The change is the moment it appears, which may be well after the press (a file is read first).
 */
export function useStepClicks({ newStep = false }: { newStep?: boolean } = {}) {
  const changedAt = useRef(Number.NEGATIVE_INFINITY);
  const direct = useRef<boolean>(false);
  useLayoutEffect(() => {
    if (newStep) {
      changedAt.current = performance.now();
    }
  }, [newStep]);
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
    onPurpose: (action?: () => void) => ({
      onClick: (event: MouseEvent) => {
        const repeated = direct.current
          ? event.timeStamp - changedAt.current < DOUBLE_TAP_MS
          : event.detail > 1;
        if (event.detail === 0 || !repeated) {
          action?.();
        } else {
          event.preventDefault();
        }
      },
      onPointerDown,
    }),
  };
}
