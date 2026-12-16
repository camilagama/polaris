import type { Dom } from "./dom";

/**
 * The two lines of each area: one announced politely (loading, how many were found) and one alert that takes the
 * focus, so a keyboard or screen reader user lands on the problem (AC-14, AC-15).
 */
export interface Notice {
  /** Something went wrong: the sentence is shown, announced and focused. */
  alert: (text: string) => void;
  clear: () => void;
  element: HTMLElement;
  /**
   * An automatic read that started by itself when the screen opened failed: the sentence is shown and announced like
   * an alert, but the focus moves to it only when the operator is not on a field, link or button, so it does not take
   * them out of what they are typing.
   */
  readFailed: (text: string) => void;
  /** Progress or a result, announced without moving the focus. */
  status: (text: string) => void;
  /** The result of an action the operator confirmed: announced and focused, so the next key starts from it. */
  success: (text: string) => void;
}

const INTERACTIVE_TAGS = new Set([
  "a",
  "button",
  "input",
  "select",
  "textarea",
]);

function isOnInteractiveElement(dom: Dom): boolean {
  const active = dom.document.activeElement;
  return active !== null && INTERACTIVE_TAGS.has(active.tagName.toLowerCase());
}

export function createNotice(dom: Dom): Notice {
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
  const clear = () => {
    status.textContent = "";
    alert.textContent = "";
    alert.setAttribute("hidden", "");
  };
  const show = (text: string) => {
    clear();
    alert.textContent = text;
    alert.removeAttribute("hidden");
  };
  return {
    alert: (text) => {
      show(text);
      alert.focus();
    },
    clear,
    element: dom.el("div", { class: "notice" }, status, alert),
    readFailed: (text) => {
      show(text);
      if (!isOnInteractiveElement(dom)) {
        alert.focus();
      }
    },
    status: (text) => {
      clear();
      status.textContent = text;
    },
    success: (text) => {
      clear();
      status.textContent = text;
      status.focus();
    },
  };
}
