import { RELOAD_CASE } from "./refused-reload";

/**
 * Hides everything under `root` but the elements in `keep` and what holds them. True when a part it hid had `focused`.
 */
export function keepOnly(
  root: Element,
  keep: readonly Element[],
  focused: Node | null
): boolean {
  let lost = false;
  for (const child of root.children) {
    if (keep.includes(child)) {
      continue;
    }
    if (keep.some((kept) => child.contains(kept))) {
      lost = keepOnly(child, keep, focused) || lost;
    } else {
      lost = child.contains(focused) || lost;
      child.setAttribute("hidden", "");
    }
  }
  return lost;
}

/** Hides the "Recarregar o atendimento" buttons under `root`, for a screen that already offers its own. */
export function hideReloads(root: Element): void {
  for (const child of root.children) {
    if (
      child.tagName.toLowerCase() === "button" &&
      child.textContent === RELOAD_CASE
    ) {
      child.setAttribute("hidden", "");
    } else {
      hideReloads(child);
    }
  }
}
