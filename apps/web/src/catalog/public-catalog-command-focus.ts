export const SHOW_ALL_ID = "catalog-show-all";
export const HIDE_ALL_ID = "catalog-hide-all";

const PAIR_OF: Readonly<Record<string, string>> = {
  [HIDE_ALL_ID]: SHOW_ALL_ID,
  [SHOW_ALL_ID]: HIDE_ALL_ID,
};

/** The control the person pressed: the focus is on it when the command starts, and nowhere (the body) when a mouse click did not focus it. */
export function controlPressed(): HTMLElement | null {
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body
    ? active
    : null;
}

function isOff(element: HTMLElement) {
  return element.matches(":disabled, [data-disabled]");
}

/** The focus is lost when it is on the body, on a control that went off under it, or on one that left the page. */
function focusIsLost() {
  const active = document.activeElement;
  return (
    !(active instanceof HTMLElement) ||
    active === document.body ||
    !active.isConnected ||
    isOff(active)
  );
}

function candidatesOf(pressed: HTMLElement): HTMLElement[] {
  const pair = document.getElementById(PAIR_OF[pressed.id] ?? "");
  return [pressed, ...(pair ? [pair] : [])];
}

/**
 * After a command and the read that follows it, gives the focus back to the control the person pressed, so a
 * keyboard or screen reader user does not start over from the top of the page. A control that is off now yields
 * to its pair ("Mostrar todos" and "Tirar todos"); one that left the page yields to the title. A person who
 * already went to another control keeps it.
 */
export function restoreCommandFocus(
  pressed: HTMLElement | null,
  title: HTMLElement | null
): void {
  if (pressed === null || !focusIsLost()) {
    return;
  }
  const target = candidatesOf(pressed).find(
    (candidate) => candidate.isConnected && !isOff(candidate)
  );
  (target ?? title)?.focus({ preventScroll: true });
}
