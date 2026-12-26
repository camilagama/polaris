import type { ExpenseCategoryReadModel } from "@polaris/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { orpcClient } from "../lib/orpc";
import { readWithRetry } from "../lib/read-with-retry";
import { expenseErrorMessage } from "./expense-errors";

export interface ExpenseCategoriesState {
  categories: ExpenseCategoryReadModel[];
  error: string | null;
  isLoading: boolean;
}

/**
 * Every category of the organization, archived ones included (an old expense
 * can still be in one). The server creates the default categories the first
 * time they are read.
 */
export function useExpenseCategories(organizationId: string) {
  const [state, setState] = useState<ExpenseCategoriesState>({
    categories: [],
    error: null,
    isLoading: true,
  });
  /** A read of this store's categories has answered; a later one that fails leaves them on screen. */
  const [read, setRead] = useState(false);
  const sequence = useRef(0);
  const reading = useRef<boolean>(false);

  /** False only when this read failed; one a newer read overtook is not a failure. */
  const reload = useCallback(async (): Promise<boolean> => {
    sequence.current += 1;
    const requestSequence = sequence.current;
    reading.current = true;
    setState((current) => ({ ...current, error: null, isLoading: true }));
    try {
      const result = await readWithRetry(
        (signal) =>
          orpcClient.expense.listCategories(
            { organizationId, status: "all" },
            { signal }
          ),
        { isCurrent: () => requestSequence === sequence.current }
      );
      if (requestSequence === sequence.current) {
        reading.current = false;
        setRead(true);
        setState({
          categories: result.categories,
          error: null,
          isLoading: false,
        });
      }
      return true;
    } catch (caughtError) {
      if (requestSequence !== sequence.current) {
        return true;
      }
      reading.current = false;
      setState((current) => ({
        ...current,
        error: expenseErrorMessage(caughtError, "category-load"),
        isLoading: false,
      }));
      return false;
    }
  }, [organizationId]);

  useEffect(() => {
    setRead(false);
    reload();
    return () => {
      sequence.current += 1;
      reading.current = false;
    };
  }, [reload]);

  /**
   * Puts a category the server just returned into the list, replacing its older version. A read still in flight
   * may have left before the save and would bring the old list back: it is overtaken by a new one, and the saved
   * category stays in the list meanwhile (and if the new read fails).
   */
  const upsert = useCallback(
    (category: ExpenseCategoryReadModel) => {
      setState((current) => {
        const exists = current.categories.some(({ id }) => id === category.id);
        return {
          ...current,
          categories: exists
            ? current.categories.map((item) =>
                item.id === category.id ? category : item
              )
            : [...current.categories, category],
        };
      });
      if (reading.current) {
        reload();
      }
    },
    [reload]
  );

  return { read, reload, state, upsert };
}
