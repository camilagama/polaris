import type { Notice } from "./notice";

interface AddedRows {
  /** The rows a "Carregar mais" just put on the table. */
  added: readonly HTMLElement[];
  moreButton: HTMLElement;
  notice: Notice;
  /** The count line, said as it is whichever way the focus goes. */
  text: string;
}

function firstControl(rows: readonly HTMLElement[]): HTMLElement | null {
  for (const row of rows) {
    const control = row.querySelector("a") ?? row.querySelector("button");
    if (control !== null) {
      return control;
    }
  }
  return null;
}

/**
 * After a page is added to a list: the focus goes to the first link or button of the new rows. Rows with none (a
 * read-only row, a dash) must not leave the focus on a "Carregar mais" that is about to be hidden, so when no page is
 * left it goes to the count line, which is announced and focused; while there are more pages the focus stays on the
 * button.
 */
export function focusAdded({
  added,
  moreButton,
  notice,
  text,
}: AddedRows): void {
  const control = firstControl(added);
  if (control !== null) {
    notice.status(text);
    control.focus();
    return;
  }
  if (moreButton.hasAttribute("hidden")) {
    notice.success(text);
    return;
  }
  notice.status(text);
  moreButton.focus();
}
