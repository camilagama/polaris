/**
 * Runs a focus change after React has committed the state that made the target
 * focusable or valid. A timeout (not an animation frame) also fires in tabs the
 * browser throttles.
 */
export function focusLater(focus: () => void): void {
  window.setTimeout(focus, 0);
}

/**
 * The focus is lost when nothing holds it, it sits on the page itself, or the control that had it left the page or
 * went off under it. A control that is only `aria-disabled` keeps the focus: it is still reachable and reads its reason.
 */
export function focusIsLost(): boolean {
  const active = document.activeElement;
  return (
    active === null ||
    active === document.body ||
    active === document.documentElement ||
    !active.isConnected ||
    active.matches(":disabled, [data-disabled]")
  );
}
