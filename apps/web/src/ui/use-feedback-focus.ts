import { type RefObject, useCallback, useEffect, useState } from "react";

/**
 * Returns a stable function that moves the focus to the element of `ref`. The focus moves in an effect, after the
 * render that draws the message: a timer could run before it. Each call counts, so two calls in a row focus twice.
 */
export function useFeedbackFocus(
  ref: RefObject<HTMLElement | null>
): () => void {
  const [requests, setRequests] = useState(0);
  const focusFeedback = useCallback(
    () => setRequests((count) => count + 1),
    []
  );
  useEffect(() => {
    if (requests > 0) {
      ref.current?.focus();
    }
  }, [requests, ref]);
  return focusFeedback;
}
