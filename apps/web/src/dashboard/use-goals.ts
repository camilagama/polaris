import type { GoalReadModel } from "@polaris/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import { goalErrorMessage } from "./goal-errors";

export interface GoalsState {
  error: string | null;
  goals: GoalReadModel[];
  isLoading: boolean;
}

/**
 * Every goal of the organization, read from the server. Reading also settles
 * the goals (one that reached its target becomes completed, one whose period
 * ended without it is missed), so what comes back is always current. Every
 * request takes a sequence number, so a late answer never replaces a newer one.
 * `reload` resolves to true only when a read that answers for the screen
 * concluded: a read overtaken by a newer one resolves to what the newer one
 * resolves to, and to false when nothing took its place (the organization
 * changed or the screen left), since no read of this list concluded.
 */
export function useGoals(organizationId: string) {
  const [state, setState] = useState<GoalsState>({
    error: null,
    goals: [],
    isLoading: true,
  });
  const sequence = useRef(0);
  const newest = useRef<{
    organizationId: string;
    read: Promise<boolean>;
  } | null>(null);

  const answeredByNewer = useCallback((): Promise<boolean> => {
    const read = newest.current;
    return read?.organizationId === organizationId
      ? read.read
      : Promise.resolve(false);
  }, [organizationId]);

  const readList = useCallback(async (): Promise<boolean> => {
    sequence.current += 1;
    const requestSequence = sequence.current;
    setState((current) => ({ ...current, error: null, isLoading: true }));
    try {
      const result = await readWithRetry(
        (signal) =>
          orpcClient.goal.list({ organizationId, status: "all" }, { signal }),
        { isCurrent: () => requestSequence === sequence.current }
      );
      if (requestSequence === sequence.current) {
        setState({ error: null, goals: result.goals, isLoading: false });
        return true;
      }
      return answeredByNewer();
    } catch (caughtError) {
      if (requestSequence === sequence.current) {
        setState((current) => ({
          ...current,
          error: goalErrorMessage(caughtError, "load"),
          isLoading: false,
        }));
        return false;
      }
      return answeredByNewer();
    }
  }, [answeredByNewer, organizationId]);

  const reload = useCallback((): Promise<boolean> => {
    const read = readList();
    newest.current = { organizationId, read };
    return read;
  }, [organizationId, readList]);

  useEffect(() => {
    reload();
    return () => {
      sequence.current += 1;
      newest.current = null;
    };
  }, [reload]);

  return { reload, state };
}
