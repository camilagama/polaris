import type { Dom } from "./dom";

/**
 * What the case screen keeps for a panel that it makes again at every read of the case, so that a command answered
 * after its panel was replaced is still said, by the panel on screen.
 */
export interface PanelScreen<A> {
  /** The number of the read that drew the panel made last. */
  drawn: number;
  /**
   * The latest answer since the last send, and the latest case read by then: a panel drawn by a newer read than
   * the one before says it.
   */
  latest: { answer: A; read: number } | null;
  /** The number of the latest read of the case. */
  read: () => number;
  /** Says an answer on the panel made last, which is the one on screen. */
  say: ((answer: A) => void) | null;
  /** How many commands were sent. */
  sends: number;
}

export function panelScreen<A>(read: () => number): PanelScreen<A> {
  return { drawn: 0, latest: null, read, say: null, sends: 0 };
}

/** A command is sent: what was answered before is not said again. The result says whether it is still the last one. */
export function newSend<A>(screen: PanelScreen<A>): () => boolean {
  screen.latest = null;
  screen.sends += 1;
  const mine = screen.sends;
  return () => screen.sends === mine;
}

/** Puts a new panel on screen; it says what was answered while the read that drew it was on its way. */
export function takeOver<A>(
  screen: PanelScreen<A>,
  say: (answer: A) => void
): void {
  screen.say = say;
  // the panel it replaces said it and is gone
  if (screen.latest !== null && screen.latest.read > screen.drawn) {
    say(screen.latest.answer);
  }
  screen.drawn = screen.read();
}

/** True when the panel that says with `here` was replaced, and the one on screen said the answer. */
export function saidElsewhere<A>(
  screen: PanelScreen<A>,
  here: (answer: A) => void,
  answer: A
): boolean {
  screen.latest = { answer, read: screen.read() };
  if (screen.say === here) {
    return false;
  }
  screen.say?.(answer);
  return true;
}

/**
 * The line of a late answer. It is not the panel's notice: that one takes the focus, and every line said there covers
 * the one before. It takes the focus only when the panel moves it there, or when it had it: the focus on the sentence
 * before goes to the new one.
 */
export function lateLine(dom: Dom) {
  const status = dom.el("p", {
    class: "status",
    role: "status",
    tabindex: "-1",
  });
  const alert = dom.el("p", {
    class: "alert",
    hidden: "",
    role: "alert",
    tabindex: "-1",
  });
  const forget = () => {
    status.textContent = "";
    alert.textContent = "";
    alert.setAttribute("hidden", "");
  };
  return {
    element: dom.el("div", { class: "notice" }, status, alert),
    forget,
    say: (text: string, problem: boolean): HTMLElement => {
      // read before forgetting: a browser takes the focus off a line as it is hidden
      const { activeElement } = dom.document;
      const held = activeElement === status || activeElement === alert;
      forget();
      const line = problem ? alert : status;
      line.textContent = text;
      if (problem) {
        alert.removeAttribute("hidden");
      }
      if (held) {
        line.focus();
      }
      return line;
    },
  };
}
