import type { ExpenseRuleReadModel } from "@polaris/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import { expenseErrorMessage } from "./expense-errors";

export interface ExpenseRulesState {
  error: string | null;
  isLoading: boolean;
  rules: ExpenseRuleReadModel[];
}

/**
 * Every recurring rule of the organization, paused ones included. Reading the
 * rules makes the server generate the occurrences that fell due, so the
 * "next occurrence" of each rule is always current. `enabled` false reads
 * nothing (the state starts "loading"): the Recorrentes part asks for the rules
 * only once it has been in front. Turning it off drops the read in flight, so
 * its answer never arrives to end the loading: the cleanup ends it.
 */
export function useExpenseRules(organizationId: string, enabled: boolean) {
  const [state, setState] = useState<ExpenseRulesState>({
    error: null,
    isLoading: true,
    rules: [],
  });
  const sequence = useRef(0);

  /** False only when this read failed; one a newer read overtook is not a failure. */
  const reload = useCallback(async (): Promise<boolean> => {
    sequence.current += 1;
    const requestSequence = sequence.current;
    setState((current) => ({ ...current, error: null, isLoading: true }));
    try {
      const result = await readWithRetry(
        (signal) =>
          orpcClient.expense.listRules(
            { organizationId, status: "all" },
            { signal }
          ),
        { isCurrent: () => requestSequence === sequence.current }
      );
      if (requestSequence === sequence.current) {
        setState({ error: null, isLoading: false, rules: result.rules });
      }
      return true;
    } catch (caughtError) {
      if (requestSequence !== sequence.current) {
        return true;
      }
      setState((current) => ({
        ...current,
        error: expenseErrorMessage(caughtError, "rule-load"),
        isLoading: false,
      }));
      return false;
    }
  }, [organizationId]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    reload();
    return () => {
      sequence.current += 1;
      setState((current) =>
        current.isLoading ? { ...current, isLoading: false } : current
      );
    };
  }, [enabled, reload]);

  /** Puts a rule the server just returned into the list, replacing its older version. */
  const upsert = useCallback((rule: ExpenseRuleReadModel) => {
    setState((current) => {
      const exists = current.rules.some(({ id }) => id === rule.id);
      return {
        ...current,
        rules: exists
          ? current.rules.map((item) => (item.id === rule.id ? rule : item))
          : [...current.rules, rule],
      };
    });
  }, []);

  return { reload, state, upsert };
}
