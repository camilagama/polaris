import { type RefObject, useEffect, useRef } from "react";
import { focusLater } from "../lib/focus";
import type { Feedback } from "./use-command-runner";

/**
 * The fields and buttons of a form are off while its command runs, so the focus falls to the page. When the server
 * refuses, the notice at the top takes it: the refusal may not be about one field. Each new `feedback` object is a new
 * refusal (the runner clears it before every command), so the same sentence twice moves the focus twice, and typing
 * does not. A conflict closes the dialog in the same turn that brings the notice: the one in a dialog that is closing
 * is left alone, so it does not fight the focus going back to what opened the dialog.
 */
export function useFeedbackFocus(
  feedback: Feedback | null
): RefObject<HTMLDivElement | null> {
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (feedback?.kind !== "error") {
      return;
    }
    focusLater(() => {
      const alert = notice.current;
      if (alert && !alert.closest("[data-closed]")) {
        alert.focus();
      }
    });
  }, [feedback]);
  return notice;
}
