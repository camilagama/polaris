import type { RefObject } from "react";
import { focusLater } from "../lib/focus";

function focusIsLost(rowSelector: string): boolean {
  const active = document.activeElement;
  if (
    !active ||
    active === document.body ||
    active === document.documentElement ||
    !active.isConnected
  ) {
    return true;
  }
  if (active.matches(":disabled")) {
    return true;
  }
  return Boolean(active.closest(`${rowSelector}, [role="menu"]`));
}

/**
 * After a command from a row menu: the button that was pressed is off while the command runs and its row may leave the
 * list, so the focus falls to the page. The notice takes it unless the person already went to another control; the
 * decision is made when the focus moves, once React drew the notice.
 */
export function focusNoticeIfFocusLost(
  notice: RefObject<HTMLElement | null>,
  rowSelector: string
): void {
  focusLater(() => {
    if (focusIsLost(rowSelector)) {
      notice.current?.focus();
    }
  });
}
