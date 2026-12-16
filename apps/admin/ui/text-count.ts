import type { Dom } from "./dom";

export interface TextCount {
  /** Counts a text again: writes the counter and, when the text crosses the limit, the warning. */
  count: (text: string) => number;
  /** The visible "N de M caracteres" line, with the id `${id}-contador`. */
  counter: HTMLElement;
  /** Says once, to a screen reader, that the text went over the limit; it has no id, so it is no part of `aria-describedby`. */
  warning: HTMLElement;
}

/**
 * The counter of a short text and its spoken warning. The text counts in code points without the spaces around it,
 * like the check and the text sent. The warning is written when the text crosses the limit and emptied when it comes
 * back, so a live region says it once per crossing and not at every key typed above the limit.
 */
export function textCount(
  dom: Dom,
  id: string,
  name: string,
  max: number
): TextCount {
  const counter = dom.el(
    "p",
    { class: "hint", id: `${id}-contador` },
    `0 de ${max} caracteres`
  );
  const warning = dom.el("p", { "aria-live": "polite", class: "sr-only" });
  let over = false;
  const count = (text: string) => {
    const { length } = [...text.trim()];
    counter.textContent = `${length} de ${max} caracteres`;
    if (length > max !== over) {
      over = length > max;
      warning.textContent = over
        ? `${name}: passou do limite de ${max} caracteres.`
        : "";
    }
    return length;
  };
  return { count, counter, warning };
}
