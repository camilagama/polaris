import TriangleAlertIcon from "lucide-react/dist/esm/icons/triangle-alert";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Alert, AlertDescription, AlertTitle } from "@/ui/alert";
import { Button } from "@/ui/button";
import {
  SESSION_ENDED_HINT,
  SESSION_ENDED_TITLE,
  SIGN_IN_AGAIN_BUTTON,
  SIGN_IN_AGAIN_OPENING,
  UNSENT_INPUT_WARNING,
} from "../lib/session-ended-text";
import { currentReturnPath } from "../lib/sign-in-path";
import { useHasUnsentWork } from "../lib/unsent-work";
import { useOfflineRuntime } from "../offline/runtime/runtime-context";
import { leaveSessionOver } from "../offline/runtime/session-over";

const NOTICE = "[data-notice='session-ended']";
const FIELDS = "input, textarea, select, [contenteditable='true']";
// a form dialog may be on a step with only its buttons; a small dialog counts only while it has a field
const FORM_WINDOW = `[aria-modal="true"][data-layout="form"], [aria-modal="true"] :is(${FIELDS})`;

function bringIntoView(
  notice: HTMLElement | null,
  block: ScrollLogicalPosition
) {
  notice?.scrollIntoView?.({ block });
  notice?.focus({ preventScroll: true });
}

/**
 * For an action refused for lack of a session: the notice is what resolves it, so it takes the focus and stays in view,
 * and the screen's own error (`besideRef`) stays in view with it when both fit. Returns a stable function that does it
 * after the render that draws the error.
 */
export function useShowSessionEndedNotice(
  besideRef: RefObject<HTMLElement | null>
): () => void {
  const [requests, setRequests] = useState(0);
  const show = useCallback(() => setRequests((count) => count + 1), []);
  useEffect(() => {
    if (requests === 0) {
      return;
    }
    const notice = document.querySelector<HTMLElement>(NOTICE);
    // in this order: the notice scrolls last, so it wins when both do not fit
    besideRef.current?.scrollIntoView?.({ block: "nearest" });
    bringIntoView(notice, "nearest");
  }, [requests, besideRef]);
  return show;
}

interface SessionEndedNoticeProps {
  /**
   * The notice is the only thing the page says about it (an alert). Beside a screen that already shows
   * the error where it happened, it is a polite status: one announcement, not two.
   */
  alone?: boolean;
  /** Where to come back to after signing in; the page the person is on when not given. */
  returnTo?: string;
}

/**
 * The one component for "the session is over" (AC-17, AC-18): the title, the hint, the button "Entrar de
 * novo", and, when a screen holds something typed or picked, the warning that it can be lost. The
 * session is dead, so the button does not go through "Sair": it drops the local copy and goes to
 * `/entrar?motivo=sessao`, and the queue stays where it is.
 */
export function SessionEndedNotice({
  alone = false,
  returnTo,
}: SessionEndedNoticeProps) {
  const runtime = useOfflineRuntime();
  const [leaving, setLeaving] = useState(false);
  // each screen says by itself that it holds something typed or picked and not sent
  const unsent = useHasUnsentWork();
  const noticeRef = useRef<HTMLDivElement>(null);
  // read while rendering, before the page grows by the notice
  const [scrollOnArrival] = useState(() => globalThis.scrollY);
  // the notice can appear far from where the person is (a long sale): bring it into view and put the focus on it,
  // unless the person is filling a form
  useEffect(() => {
    const notice = noticeRef.current;
    // a field of a window is off, so without the focus, while its command runs: the window tells it. The notice is
    // behind it, and the scroll anchoring of the browser has moved the page by the height of the notice
    if (document.querySelector(FORM_WINDOW)) {
      window.scrollTo(window.scrollX, scrollOnArrival);
      return;
    }
    // with a field active the person is typing, maybe with the keyboard open: the page must not move
    // (the field would leave the screen) and the keys must not be lost, so the notice only appears (it is a status)
    if (document.activeElement?.closest(FIELDS)) {
      return;
    }
    bringIntoView(notice, "center");
  }, [scrollOnArrival]);
  const handleClick = useCallback(() => {
    setLeaving(true);
    leaveSessionOver(runtime, returnTo ?? currentReturnPath(window.location));
  }, [returnTo, runtime]);

  return (
    <Alert
      aria-label={SESSION_ENDED_TITLE}
      className="focus-ring mb-4 font-sans"
      data-notice="session-ended"
      ref={noticeRef}
      role={alone ? "alert" : "status"}
      tabIndex={-1}
      variant="warning"
    >
      <TriangleAlertIcon aria-hidden="true" />
      <AlertTitle>{SESSION_ENDED_TITLE}</AlertTitle>
      <AlertDescription stacked>
        <p>{SESSION_ENDED_HINT}</p>
        {unsent ? <p>{UNSENT_INPUT_WARNING}</p> : null}
        <Button
          aria-busy={leaving}
          disabled={leaving}
          onClick={handleClick}
          type="button"
        >
          {leaving ? SIGN_IN_AGAIN_OPENING : SIGN_IN_AGAIN_BUTTON}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
