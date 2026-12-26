import { implement } from "@orpc/server";
import { polarisContract } from "@polaris/contracts";
import {
  cancelGoal,
  evaluateActiveGoals,
  listGoals,
  listGoalTargetChanges,
  listPausedGoalIds,
  settleGoals,
  updateGoal,
  createGoal,
} from "@polaris/db/goal-repository";
import type { GoalProgress } from "@polaris/db/goal-repository";
import type { PeriodReadCounts } from "@polaris/db/economics-repository";
import { logger, opaqueId } from "@polaris/observability/logger";
import type { WorkerBindings } from "../environment";
import type { withTenantRequestContext } from "../tenant-request-context";
import type { ReadAfterDueExpenses } from "./due-expenses";

interface GoalRpcContext {
  bindings: WorkerBindings;
  request: Request;
  requestId: string;
}

const defaultGoalRepository = {
  cancelGoal,
  createGoal,
  evaluateActiveGoals,
  listGoalTargetChanges,
  listGoals,
  listPausedGoalIds,
  settleGoals,
  updateGoal,
};

/** The repository functions the handlers call; tests replace any of them. */
export type GoalRepository = typeof defaultGoalRepository;

interface GoalRpcDependencies {
  goalRepository: Partial<GoalRepository> | undefined;
  readAfterDueExpenses: ReadAfterDueExpenses;
  requestAuditId: (requestId: string) => string | null;
  toRpcError: (error: unknown) => never;
  withTenantRequestContext: typeof withTenantRequestContext;
}

const CAPABILITY = "goal:manage";

const encoder = new TextEncoder();

/** What the goals' periods read in one `goal.list` (counts only), for its record. */
interface GoalReadTally {
  organizationId: string | undefined;
  periods: number;
  reads: Record<keyof PeriodReadCounts, number>;
}

function emptyTally(): GoalReadTally {
  return {
    organizationId: undefined,
    periods: 0,
    reads: {
      adjustments: 0,
      cancellations: 0,
      items: 0,
      linkedExpenses: 0,
      operatingExpenses: 0,
      payments: 0,
      returnLines: 0,
      sales: 0,
    },
  };
}

function addReads(tally: GoalReadTally, reads: PeriodReadCounts): void {
  tally.periods += 1;
  for (const key of Object.keys(tally.reads) as (keyof PeriodReadCounts)[]) {
    tally.reads[key] += reads[key];
  }
}

function settlementsOf(progress: readonly GoalProgress[]) {
  return progress.flatMap((entry) =>
    entry.settlement
      ? [
          {
            achievedValue: entry.evaluation.progress,
            expectedVersion: entry.version,
            goalId: entry.goalId,
            settlement: entry.settlement,
          },
        ]
      : []
  );
}

type GoalRow = Awaited<ReturnType<GoalRepository["createGoal"]>>;

interface Progress {
  periodEnded: boolean;
  percent: string | null;
  reached: boolean;
  value: string;
}

function goalReadModel(
  goal: GoalRow,
  progress: Progress | null,
  paused = false
) {
  return {
    achievedValue: goal.achievedValue,
    createdAt: goal.createdAt.toISOString(),
    endsOn: goal.endsOn,
    id: goal.id,
    kind: goal.kind as "net_sales" | "operating_result" | "sale_count",
    name: goal.name,
    organizationId: goal.organizationId,
    paused: paused && goal.status === "active",
    progress: goal.status === "active" ? progress : null,
    settledAt: goal.settledAt?.toISOString() ?? null,
    startsOn: goal.startsOn,
    status: goal.status as "active" | "cancelled" | "completed" | "missed",
    target: goal.target,
    updatedAt: goal.updatedAt.toISOString(),
    version: goal.version,
  };
}

/**
 * Goals. Every operation needs `goal:manage`. Listing evaluates the active
 * goals over their period and reads the goals in one repeatable-read
 * transaction that never writes (the economics need the snapshot). Only when
 * a goal reached its target or its period ended, a second short transaction
 * settles it and reads the goals again: that is how a completed goal stays
 * completed. Before that, when an operating result goal would miss a recurring
 * expense that is due, it is generated and the evaluation starts over
 * (`readAfterDueExpenses`).
 */
export function createGoalRpcHandlers(dependencies: GoalRpcDependencies) {
  const implementContract =
    implement(polarisContract).$context<GoalRpcContext>();
  const repository = {
    ...defaultGoalRepository,
    ...dependencies.goalRepository,
  };

  const run = <T>(
    context: GoalRpcContext,
    organizationId: string,
    operation: Parameters<
      typeof dependencies.withTenantRequestContext<T>
    >[0]["operation"],
    isolationLevel?: "read committed" | "repeatable read"
  ) =>
    dependencies
      .withTenantRequestContext({
        bindings: context.bindings,
        capability: CAPABILITY,
        ...(isolationLevel ? { isolationLevel } : {}),
        operation,
        request: context.request,
        requestedOrganizationId: organizationId,
      })
      .catch(dependencies.toRpcError);

  const audit = (context: GoalRpcContext) =>
    dependencies.requestAuditId(context.requestId);

  /**
   * Evaluates the active goals in one snapshot and, only when it asks for a
   * settlement, settles it in a second short transaction. Run before editing
   * or cancelling too, so a goal that already reached its target (or whose
   * period ended) is settled instead of being changed under the person's feet.
   */
  const evaluateAndSettle = async (
    context: GoalRpcContext,
    organizationId: string
  ) => {
    const { progress } = await dependencies.readAfterDueExpenses(
      context,
      organizationId,
      async () => {
        const evaluated = await run(
          context,
          organizationId,
          (transaction, identity) =>
            repository.evaluateActiveGoals(transaction, identity),
          "repeatable read"
        );
        return evaluated.expensesDue ? null : evaluated;
      }
    );
    const settlements = settlementsOf(progress);
    if (settlements.length > 0) {
      await run(context, organizationId, (transaction, identity) =>
        repository.settleGoals(transaction, identity, settlements)
      );
    }
    return progress;
  };

  // WARNING: `goal.list` is a `read` for the rate limit (a wider bucket) only while what it writes stays
  // idempotent, restricted to the caller's own principal and derived from a fact already recorded (the
  // settlement of a period that ended, and the recurring expenses that fell due, which `report.periodSummary`
  // generates too; `verify-home-writes-gate` proves an opening with nothing left to do writes nothing, and
  // `verify-expense-recurrence-gate` that generating twice makes each occurrence once).
  // Any new effect with business meaning needs `kind: "write"` in the contract.
  const list = implementContract.goal.list.handler(
    async ({ context, input }) => {
      const started = Date.now();
      const tally = emptyTally();
      const snapshot = await dependencies.readAfterDueExpenses(
        context,
        input.organizationId,
        () =>
          run(
            context,
            input.organizationId,
            async (transaction, identity) => {
              // a retried or repeated transaction counts again from zero
              Object.assign(tally, emptyTally(), {
                organizationId: identity.organizationId,
              });
              const evaluated = await repository.evaluateActiveGoals(
                transaction,
                identity,
                (reads) => addReads(tally, reads)
              );
              if (evaluated.expensesDue) {
                return null;
              }
              return {
                goals:
                  input.status === "all"
                    ? evaluated.goals
                    : evaluated.goals.filter(
                        (row) => row.status === input.status
                      ),
                paused: evaluated.paused,
                progress: evaluated.progress,
              };
            },
            "repeatable read"
          )
      );
      const { progress } = snapshot;
      const settlements = settlementsOf(progress);
      // only a settlement opens a second transaction, and the goals are then read as they are after it
      const current =
        settlements.length === 0
          ? snapshot
          : await run(
              context,
              input.organizationId,
              async (transaction, identity) => {
                await repository.settleGoals(
                  transaction,
                  identity,
                  settlements
                );
                return {
                  goals: await repository.listGoals(transaction, identity, {
                    status: input.status,
                  }),
                  paused: await repository.listPausedGoalIds(
                    transaction,
                    identity
                  ),
                };
              }
            );
      const { goals } = current;
      const byGoal = new Map(progress.map((entry) => [entry.goalId, entry]));
      const paused = new Set(current.paused);
      const output = {
        goals: goals.map((row) => {
          const entry = byGoal.get(row.id);
          return goalReadModel(
            row,
            entry && entry.version === row.version
              ? {
                  periodEnded: entry.evaluation.periodEnded,
                  percent: entry.evaluation.percent,
                  reached: entry.evaluation.reached,
                  value: entry.evaluation.progress,
                }
              : null,
            paused.has(row.id)
          );
        }),
      };
      // counts only, never a target, an amount or a name (the input of M16)
      logger.info("goal_list_read", {
        durationMs: Date.now() - started,
        goals: output.goals.length,
        measuredPeriods: tally.periods,
        organizationId: opaqueId(tally.organizationId),
        reads: { ...tally.reads },
        requestId: context.requestId,
        responseBytes: encoder.encode(JSON.stringify(output)).byteLength,
        settlementsAsked: settlements.length,
      });
      return output;
    }
  );

  const create = implementContract.goal.create.handler(
    async ({ context, input }) => {
      // a goal that already reached its target or whose period ended no longer
      // counts against the plan's limit, but only once it is settled
      await evaluateAndSettle(context, input.organizationId);
      return goalReadModel(
        await run(context, input.organizationId, (transaction, identity) =>
          repository.createGoal(transaction, identity, {
            endsOn: input.endsOn,
            kind: input.kind,
            name: input.name ?? null,
            requestId: audit(context),
            startsOn: input.startsOn,
            target: input.target,
          })
        ),
        null
      );
    }
  );

  const update = implementContract.goal.update.handler(
    async ({ context, input }) => {
      await evaluateAndSettle(context, input.organizationId);
      const result = await run(
        context,
        input.organizationId,
        (transaction, identity) =>
          repository.updateGoal(transaction, identity, {
            expectedVersion: input.expectedVersion,
            id: input.id,
            ...(input.name === undefined ? {} : { name: input.name }),
            requestId: audit(context),
            target: input.target,
          })
      );
      return {
        changed: result.changed,
        goal: goalReadModel(result.goal, null),
      };
    }
  );

  const cancel = implementContract.goal.cancel.handler(
    async ({ context, input }) => {
      await evaluateAndSettle(context, input.organizationId);
      const result = await run(
        context,
        input.organizationId,
        (transaction, identity) =>
          repository.cancelGoal(transaction, identity, {
            expectedVersion: input.expectedVersion,
            id: input.id,
            requestId: audit(context),
          })
      );
      return {
        changed: result.changed,
        goal: goalReadModel(result.goal, null),
      };
    }
  );

  const targetChanges = implementContract.goal.targetChanges.handler(
    async ({ context, input }) => {
      const changes = await run(
        context,
        input.organizationId,
        (transaction, identity) =>
          repository.listGoalTargetChanges(transaction, identity, input.id)
      );
      return {
        changes: changes.map((change) => ({
          changedAt: change.changedAt.toISOString(),
          newTarget: change.newTarget,
          previousTarget: change.previousTarget,
        })),
      };
    }
  );

  return { cancel, create, list, targetChanges, update };
}
