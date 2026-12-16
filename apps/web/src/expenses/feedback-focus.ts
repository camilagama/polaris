import { type RefObject, useEffect, useRef } from "react";
import { focusLater } from "../lib/focus";
import type { Feedback } from "./use-command-runner";

/**
 * The fields and buttons of a form are off while its command runs, so the focus falls to the page. When the server
 * refuses, the notice at the top takes it: the refusal may not be about one field. Each new `feedback` object is a new
 * refusal (the runner clears it before every command), so the same sentence twice moves the focus twice, and typing
 * does not.
 */
export function useFeedbackFocus(
  feedback: Feedback | null
): RefObject<HTMLDivElement | null> {
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (feedback) {
      focusLater(() => notice.current?.focus());
    }
  }, [feedback]);
  return notice;
}
