import type { GoalReadModel } from "@polaris/contracts";
import { useCallback, useState } from "react";
import type { Feedback } from "../expenses/use-command-runner";
import { NOTHING_CHANGED_TEXT } from "../lib/nothing-changed-text";
import { orpcClient } from "../lib/orpc";
import { rpcErrorCode } from "../lib/rpc-error";
import { isLimitReached } from "../subscription/limit-help-model";
import {
  type GoalAction,
  goalErrorMessage,
  isGoalWriteInDoubt,
} from "./goal-errors";
import type { GoalCreateInput, GoalEditInput } from "./goal-model";

/** `limit`: the plan's limit refused the new goal; nothing changed, and the form keeps what was typed. */
export type GoalOutcome = "conflict" | "failed" | "limit" | "ok";

/**
 * The commands of the goals panel, one at a time: the busy key disables the
 * buttons, and the result becomes a message. After a conflict, a success or a
 * write that may have been saved (no answer, a 5xx) the list is read again,
 * because the server settles goals when it reads them and the answers of
 * update and cancel carry no progress. The message of a conflict is set only
 * after that read, because it may say the list was updated only when the read
 * finished; the message of a write in doubt is set before it and stays. Never
 * throws.
 */
export function useGoalCommands(
  organizationId: string,
  reload: () => Promise<boolean>
) {
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const clearFeedback = useCallback(() => setFeedback(null), []);

  const run = useCallback(
    async (
      key: string,
      action: GoalAction,
      command: () => Promise<string>
    ): Promise<GoalOutcome> => {
      setBusy(key);
      setFeedback(null);
      let outcome: GoalOutcome;
      let refusal: unknown;
      let inDoubt = false;
      try {
        setFeedback({ kind: "success", text: await command() });
        outcome = "ok";
      } catch (caughtError) {
        refusal = caughtError;
        inDoubt = isGoalWriteInDoubt(caughtError, action);
        if (isLimitReached(caughtError)) {
          outcome = "limit";
        } else {
          outcome =
            rpcErrorCode(caughtError) === "CONFLICT" ? "conflict" : "failed";
        }
        if (outcome !== "conflict") {
          setFeedback({
            kind: "error",
            text: goalErrorMessage(caughtError, action),
          });
        }
      }
      if (outcome !== "failed" || inDoubt) {
        const listRead = (await reload()) !== false;
        if (outcome === "conflict") {
          setFeedback({
            kind: "error",
            text: goalErrorMessage(refusal, action, listRead),
          });
        }
      }
      setBusy(null);
      return outcome;
    },
    [reload]
  );

  const create = useCallback(
    (input: GoalCreateInput) =>
      run("create", "create", async () => {
        await orpcClient.goal.create({ ...input, organizationId });
        return "Meta criada.";
      }),
    [organizationId, run]
  );

  const update = useCallback(
    (goal: GoalReadModel, input: GoalEditInput) =>
      run(`update:${goal.id}`, "update", async () => {
        const result = await orpcClient.goal.update({
          expectedVersion: goal.version,
          id: goal.id,
          name: input.name,
          organizationId,
          target: input.target,
        });
        return result.changed ? "Meta atualizada." : NOTHING_CHANGED_TEXT;
      }),
    [organizationId, run]
  );

  const cancel = useCallback(
    (goal: GoalReadModel) =>
      run(`cancel:${goal.id}`, "cancel", async () => {
        const result = await orpcClient.goal.cancel({
          expectedVersion: goal.version,
          id: goal.id,
          organizationId,
        });
        return result.changed
          ? "Meta cancelada. Ela fica na lista, só para leitura."
          : "A meta já estava cancelada.";
      }),
    [organizationId, run]
  );

  return { busy, cancel, clearFeedback, create, feedback, update };
}
