import type { RefObject } from "react";
import { focusLater } from "../lib/focus";

function isMenuOfAnotherRow(menu: Element, rowSelector: string): boolean {
  const triggerId = menu.getAttribute("aria-labelledby");
  const trigger = triggerId ? document.getElementById(triggerId) : null;
  return Boolean(trigger?.isConnected && !trigger.closest(rowSelector));
}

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
  if (active.closest(rowSelector)) {
    return true;
  }
  const menu = active.closest('[role="menu"]');
  return menu !== null && !isMenuOfAnotherRow(menu, rowSelector);
}

/**
 * After a command from a row menu: the button that was pressed is off while the command runs and its row may leave the
 * list, so the focus falls to the page. The notice takes it unless the person already went to another control; the
 * decision is made when the focus moves, once React drew the notice. The menu is drawn outside the row, so it is tied
 * to its row by the `aria-labelledby` the menu carries (the id of its button): only the menu of this row counts as lost.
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
