import { type RefObject, useEffect } from "react";

interface ArchivableRow {
  id: string;
  status: string;
  version: number;
}

interface DropRestoredUndoInput<Row> {
  /** The row as the archive answered with it, the one "Desfazer" would restore; `null` without that offer. */
  archived: Row | null | undefined;
  /** Takes the notice "arquivado." and its "Desfazer" away. */
  drop: () => void;
  error: string | null;
  feedbackRef: RefObject<HTMLElement | null>;
  focusFeedback: () => void;
  /** The sentence on the screen: an offer left behind without it is not touched. */
  notice: string | null;
  pendingAction: string | null;
  /** The rows as read, before the search or the page of the list. */
  rows: readonly Row[];
}

/**
 * A "Desfazer" whose answer was lost may have restored the row: once a read brings it back active, the notice
 * "arquivado." is no longer true. Only with the error on the screen and nothing on the way, and only a version newer
 * than the archived one proves it (the screen may still show the rows from before the archive). A row the list does
 * not hold proves nothing.
 */
export function useDropRestoredUndo<Row extends ArchivableRow>({
  archived,
  drop,
  error,
  feedbackRef,
  focusFeedback,
  notice,
  pendingAction,
  rows,
}: DropRestoredUndoInput<Row>) {
  const failed = error !== null && pendingAction === null;
  useEffect(() => {
    if (!(failed && notice !== null && archived)) {
      return;
    }
    const restored = rows.some(
      (row) =>
        row.id === archived.id &&
        row.status === "active" &&
        row.version > archived.version
    );
    if (!restored) {
      return;
    }
    // the focused "Desfazer" leaves with the notice: the message keeps the focus
    if (feedbackRef.current?.contains(document.activeElement)) {
      focusFeedback();
    }
    drop();
  }, [archived, drop, failed, feedbackRef, focusFeedback, notice, rows]);
}
