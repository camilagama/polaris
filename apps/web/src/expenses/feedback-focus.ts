import { type RefObject, useEffect, useRef } from "react";
import { focusIsLost, focusLater } from "../lib/focus";
import { type Feedback, isCompletedRefusal } from "./use-command-runner";

/**
 * The fields and buttons of a form are off while its command runs, so the focus falls to the page. When the server
 * refuses, the notice at the top takes it: the refusal may not be about one field. Each new refusal moves the focus,
 * so the same sentence twice moves it twice, and typing does not. A refusal that only gets its sentence completed by
 * the read that follows a conflict (the runner marks that object) takes the focus only when it is lost (on the
 * page, or on a control that went off or left it) or on the notice itself: the form is on again by then and the person may be typing in it. A conflict closes the dialog in the
 * same turn that brings the notice: the one in a dialog that is closing is left alone, so it does not fight the focus
 * going back to what opened the dialog.
 */
export function useRefusalNoticeFocus(
  feedback: Feedback | null
): RefObject<HTMLDivElement | null> {
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (feedback?.kind !== "error") {
      return;
    }
    const completion = isCompletedRefusal(feedback);
    focusLater(() => {
      const alert = notice.current;
      if (!alert || alert.closest("[data-closed]")) {
        return;
      }
      if (
        completion &&
        !focusIsLost() &&
        !alert.contains(document.activeElement)
      ) {
        return;
      }
      alert.focus();
    });
  }, [feedback]);
  return notice;
}
