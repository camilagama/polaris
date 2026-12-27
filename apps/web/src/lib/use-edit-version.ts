import { useCallback, useRef } from "react";

interface VersionedRow {
  id: string;
  version: number;
}

/** A save with no certain answer: what it sent, on which version. */
interface UnconfirmedSave {
  content: string;
  version: number;
}

/** What an edit learned since its form opened: the version the next save sends, and its saves with no certain answer. */
interface EditTrail {
  id: string;
  unconfirmed: UnconfirmedSave[];
  version: number;
}

function freshTrail({ id, version }: VersionedRow): EditTrail {
  return { id, unconfirmed: [], version };
}

function trailOf(trail: EditTrail | null, editing: VersionedRow): EditTrail {
  return trail?.id === editing.id ? trail : freshTrail(editing);
}

/**
 * A row one version past a save and holding what it sent is that save: its version is the one to send. Further ahead,
 * someone else wrote in between, even if the content went back to what was sent.
 */
function followOwnSave<Row extends VersionedRow>(
  trail: EditTrail,
  rows: readonly Row[],
  contentOf: (row: Row) => string
): EditTrail {
  const row = rows.find((item) => item.id === trail.id);
  if (!row) {
    return trail;
  }
  const content = contentOf(row);
  const own = trail.unconfirmed.some(
    (save) => save.version + 1 === row.version && save.content === content
  );
  return own ? { ...trail, version: row.version } : trail;
}

/**
 * The version an edit sends: the one of the row its form opened on, until the person is told that it changed, or their
 * own save with no certain answer is found on the row. `contentOf` says what of a row a save writes, to compare with
 * what was sent; it must be a stable function.
 */
export function useEditVersion<Row extends VersionedRow>(
  contentOf: (row: Row) => string
) {
  const trailRef = useRef<EditTrail | null>(null);
  const forget = useCallback(() => {
    trailRef.current = null;
  }, []);
  /** For a caller that keeps what was typed but not the row the form opened on. */
  const start = useCallback((editing: Row) => {
    trailRef.current = freshTrail(editing);
  }, []);
  const versionToSend = useCallback(
    async (editing: Row, readRows: () => Promise<readonly Row[]>) => {
      let trail = trailOf(trailRef.current, editing);
      // that save may be on the row already: the list is read before the change is sent again; if this read fails, the
      // last one that came back still says it, and the server refuses a version that moved since
      if (trail.unconfirmed.length > 0) {
        trail = followOwnSave(trail, await readRows(), contentOf);
        trailRef.current = trail;
      }
      return trail.version;
    },
    [contentOf]
  );
  /** Taken once, from the reread the person is told about: a later change is warned about again. */
  const takeReread = useCallback((editing: Row, rows: readonly Row[]) => {
    const row = rows.find((item) => item.id === editing.id);
    if (row) {
      trailRef.current = freshTrail(row);
    }
  }, []);
  /**
   * A row another command of this screen got back, its content untouched: nobody else wrote in between when the version
   * before it is the one to send, or the one an unconfirmed save left.
   */
  const followOwnChange = useCallback(
    (row: Row) => {
      const trail = trailRef.current;
      if (trail?.id !== row.id) {
        return;
      }
      const before = { ...row, version: row.version - 1 };
      if (
        followOwnSave(trail, [before], contentOf).version === before.version
      ) {
        trailRef.current = { ...trail, version: row.version };
      }
    },
    [contentOf]
  );
  const keepUnconfirmed = useCallback((editing: Row | null, sent: string) => {
    if (editing) {
      const trail = trailOf(trailRef.current, editing);
      trailRef.current = {
        ...trail,
        unconfirmed: [
          ...trail.unconfirmed,
          { content: sent, version: trail.version },
        ],
      };
    }
  }, []);
  return {
    followOwnChange,
    forget,
    keepUnconfirmed,
    start,
    takeReread,
    versionToSend,
  };
}
