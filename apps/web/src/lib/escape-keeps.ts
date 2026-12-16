import type * as React from "react";

/**
 * Esc answers an open discard question with the safe answer. It stops there: the dialog or panel around the question
 * stays open. With no question open the key is left alone.
 */
export function escapeKeeps(
  open: boolean,
  keep: () => void
): ((event: React.KeyboardEvent<HTMLElement>) => void) | undefined {
  if (!open) {
    return undefined;
  }
  return (event) => {
    if (event.key !== "Escape") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    keep();
  };
}
