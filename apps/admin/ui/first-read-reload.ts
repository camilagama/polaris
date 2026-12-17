import type { Problem } from "./api";
import type { Dom } from "./dom";

/** Reading again fixes a read that failed on the way; it does not fix a case that is not there or a refusal. */
const NOT_FIXED_BY_READING: ReadonlySet<Problem> = new Set([
  "forbidden",
  "not_found",
  "session",
]);

export interface FirstReadReload {
  /** The case is on the screen: no button now, and none for a later failed read. */
  drawn: () => void;
  /** The screen was left: the button goes, and a page restored from the cache does not get it back. */
  leave: () => void;
  /** A read failed: before anything was drawn the button shows, unless reading again cannot fix the failure. */
  failed: (problem: Problem) => void;
}

/**
 * "Recarregar o atendimento" for a case screen whose first read failed, so the operator can read again without
 * reloading the page. The button is in the page only while it is offered (`place` puts it there or takes it away),
 * waits for the answer without leaving and does nothing when used again meanwhile. `read` is the screen's own read.
 */
export function firstReadReload(
  dom: Dom,
  place: (button: HTMLButtonElement | null) => void,
  read: () => Promise<unknown>
): FirstReadReload {
  const button = dom.el(
    "button",
    { class: "secondary", type: "button" },
    "Recarregar o atendimento"
  );
  let shown = false;
  let reading = false;
  let caseDrawn = false;

  const show = (on: boolean) => {
    button.setAttribute("aria-disabled", "false");
    if (on !== shown) {
      shown = on;
      place(on ? button : null);
    }
  };

  button.addEventListener("click", async () => {
    if (reading) {
      return;
    }
    reading = true;
    button.setAttribute("aria-disabled", "true");
    try {
      await read();
    } finally {
      reading = false;
      button.setAttribute("aria-disabled", "false");
    }
  });

  const settle = () => {
    caseDrawn = true;
    show(false);
  };

  return {
    drawn: settle,
    leave: settle,
    failed: (problem) => {
      if (!caseDrawn) {
        show(!NOT_FIXED_BY_READING.has(problem));
      }
    },
  };
}
