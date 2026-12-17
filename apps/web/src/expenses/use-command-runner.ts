import type { ExpenseReadModel } from "@polaris/contracts";
import { useCallback, useRef, useState } from "react";
import { browserConnection } from "../lib/browser-connection";
import { rpcErrorCode } from "../lib/rpc-error";
import {
  type ExpenseAction,
  expenseErrorMessage,
  isWriteInDoubt,
} from "./expense-errors";

export interface Feedback {
  kind: "error" | "success";
  text: string;
  /** The expense the notice can give back ("Desfazer"), in the version the command left it: kept when the give back itself failed, so it can be tried again. */
  undo?: ExpenseReadModel;
}

const completedSentences = new WeakSet<Feedback>();

/** True for the notice that is the same refusal as the one before it, with its sentence completed by the read that followed a conflict; false for any refusal the runner made anew. */
export function isCompletedRefusal(feedback: Feedback): boolean {
  return completedSentences.has(feedback);
}

/** What a command says when it works: the sentence, and what "Desfazer" would restore, when it can. */
export type CommandSuccess = string | { text: string; undo: ExpenseReadModel };

export type CommandOutcome = "conflict" | "failed" | "ok";

function errorFeedback(
  error: unknown,
  action: ExpenseAction,
  conflict: boolean,
  retryUndo?: ExpenseReadModel
): Feedback {
  return {
    kind: "error",
    text: expenseErrorMessage(error, action, !conflict),
    ...(retryUndo && !conflict ? { undo: retryUndo } : {}),
  };
}

/**
 * Runs one command at a time for a part of the screen: the busy key disables
 * the buttons, and the result becomes a message. Never throws. Offline nothing leaves: the buttons say why (the
 * notice of the shell), so a press that still gets here, by the keyboard, sends nothing. A write with no answer or a
 * server fault may have been saved: `whenInDoubt` runs before the notice, with the busy key still on, so the form cannot
 * send it again while the screen reads the data the person will check it against. The outcome stays "failed".
 */
export function useCommandRunner() {
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  // the command (or the clearing of the notice) the notice belongs to, and the sentence a conflict gets once the read ended
  const generation = useRef(0);
  const rereadText = useRef<{ generation: number; text: string } | null>(null);

  const clearFeedback = useCallback(() => {
    generation.current += 1;
    setFeedback(null);
  }, []);

  /**
   * Called right after `run` returns, before any read: gives back what to call once the list the conflict sentence
   * talks about was read again, and the notice gets the whole sentence. It does nothing if the person started another
   * command or cleared the notice meanwhile, so a late read never completes the sentence of a newer command.
   */
  const rereadConfirmer = useCallback(() => {
    const mine = generation.current;
    return () => {
      const pending = rereadText.current;
      if (pending === null || pending.generation !== mine) {
        return;
      }
      rereadText.current = null;
      if (mine !== generation.current) {
        return;
      }
      setFeedback((current) => {
        if (current?.kind !== "error") {
          return current;
        }
        const completed = { ...current, text: pending.text };
        completedSentences.add(completed);
        return completed;
      });
    };
  }, []);

  const run = useCallback(
    async (
      key: string,
      action: ExpenseAction,
      command: () => Promise<CommandSuccess>,
      retryUndo?: ExpenseReadModel,
      whenInDoubt?: () => Promise<void>
    ): Promise<CommandOutcome> => {
      if (!browserConnection.isOnline()) {
        return "failed";
      }
      generation.current += 1;
      rereadText.current = null;
      setBusy(key);
      setFeedback(null);
      try {
        const done = await command();
        setFeedback(
          typeof done === "string"
            ? { kind: "success", text: done }
            : { kind: "success", text: done.text, undo: done.undo }
        );
        return "ok";
      } catch (caughtError) {
        const conflict = rpcErrorCode(caughtError) === "CONFLICT";
        if (whenInDoubt && isWriteInDoubt(caughtError, action)) {
          await whenInDoubt();
        }
        if (conflict) {
          rereadText.current = {
            generation: generation.current,
            text: expenseErrorMessage(caughtError, action),
          };
        }
        // a conflict means the version of the notice is old: giving back again would only conflict again
        setFeedback(errorFeedback(caughtError, action, conflict, retryUndo));
        return conflict ? "conflict" : "failed";
      } finally {
        setBusy(null);
      }
    },
    []
  );

  return {
    busy,
    clearFeedback,
    feedback,
    rereadConfirmer,
    run,
    setFeedback,
  };
}
