import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import { isDraftChanged, useHoldSwap } from "./unsent-work";

interface KeptDraftOptions<D extends object> {
  kept: D | null | undefined;
  start: () => D;
  onDraftChange: (draft: D | null) => void;
  isChanged?: (draft: D, initial: D) => boolean;
}

/**
 * The draft of a form that brings back what was typed before it closed. It begins from `kept` when there is one and
 * from `start()` otherwise; `start` runs only on mount, and its result is also the fixed point that `changed` compares
 * against. The form starts over under a new `key`, so that point never moves during its life. An Esc without typing
 * keeps nothing: `onDraftChange` gets the draft only while it differs from the start, and `null` otherwise.
 */
export function useKeptDraft<D extends object>({
  kept,
  start,
  onDraftChange,
  isChanged = isDraftChanged,
}: KeptDraftOptions<D>): {
  changed: boolean;
  draft: D;
  setDraft: Dispatch<SetStateAction<D>>;
} {
  const [initialDraft] = useState<D>(() => start());
  const [draft, setDraft] = useState<D>(() => kept ?? initialDraft);
  const changed = isChanged(draft, initialDraft);
  useEffect(
    () => onDraftChange(changed ? draft : null),
    [changed, draft, onDraftChange]
  );
  useHoldSwap(changed);
  return { changed, draft, setDraft };
}
