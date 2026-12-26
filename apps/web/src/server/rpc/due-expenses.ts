import { ExpensesDueError } from "@polaris/db/economics-repository";
import type { generateDueExpenses } from "@polaris/db/expense-repository";
import type { WorkerBindings } from "../environment";
import type { withTenantRequestContext } from "../tenant-request-context";

/** A second one covers the store's day turning between the generation and the read. */
const MAX_GENERATIONS_PER_REQUEST = 2;

interface DueExpensesDependencies {
  generateDueExpenses: typeof generateDueExpenses;
  toRpcError: (error: unknown) => never;
  withTenantRequestContext: typeof withTenantRequestContext;
}

/**
 * Runs a read that sums expenses so that no answer leaves out a recurring one
 * that fell due. `read` answers null when its snapshot has one not written yet:
 * it is generated in a short transaction of its own, which checks the person,
 * the role and the organization again, and the read starts over in a new
 * snapshot. A generation that fails, or one still due afterwards, is an error
 * of the request: never a number known to be short.
 */
export function createReadAfterDueExpenses(
  dependencies: DueExpensesDependencies
) {
  return async function readAfterDueExpenses<T>(
    context: { bindings: WorkerBindings; request: Request },
    organizationId: string,
    read: () => Promise<T | null>
  ): Promise<T> {
    for (let generations = 0; ; generations += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: each read depends on the generation before it
      const result = await read();
      if (result !== null) {
        return result;
      }
      if (generations === MAX_GENERATIONS_PER_REQUEST) {
        return dependencies.toRpcError(new ExpensesDueError());
      }
      await dependencies
        .withTenantRequestContext({
          bindings: context.bindings,
          capability: "expense:create",
          isolationLevel: "read committed",
          operation: (transaction, identity) =>
            dependencies.generateDueExpenses(transaction, identity),
          request: context.request,
          requestedOrganizationId: organizationId,
        })
        .catch(dependencies.toRpcError);
    }
  };
}

export type ReadAfterDueExpenses = ReturnType<
  typeof createReadAfterDueExpenses
>;
