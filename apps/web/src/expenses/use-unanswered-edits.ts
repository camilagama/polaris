import { useCallback, useRef } from "react";
import { type ExpenseAction, isWriteInDoubt } from "./expense-errors";

/**
 * The edits of a part of the screen whose send got no answer. The first send may have been written, so sending one
 * again keeps the sentence of a save even when the answer says `changed: false`.
 */
export function useUnansweredEdits() {
  const unanswered = useRef(new Set<string>());
  /** For a form that opens with nothing kept: a new edit, not a resend. */
  const forget = useCallback((id: string) => {
    unanswered.current.delete(id);
  }, []);
  const send = useCallback(
    async <Answer extends { changed: boolean }>(
      id: string,
      action: ExpenseAction,
      request: () => Promise<Answer>
    ) => {
      const resent = unanswered.current.has(id);
      try {
        const answer = await request();
        unanswered.current.delete(id);
        return {
          answer,
          nothingChanged: answer.changed === false && !resent,
        };
      } catch (error) {
        if (isWriteInDoubt(error, action)) {
          unanswered.current.add(id);
        }
        throw error;
      }
    },
    []
  );
  return { forget, send };
}
