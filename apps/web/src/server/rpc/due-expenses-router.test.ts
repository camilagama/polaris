import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { PeriodSummaryReadModel } from "@polaris/contracts";
import {
  ExpensesDueError,
  type PeriodReadCounts,
} from "@polaris/db/economics-repository";
import type {
  ActiveGoalsEvaluation,
  GoalProgress,
} from "@polaris/db/goal-repository";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "@polaris/db/tenant-transaction";
import { periodResult } from "@polaris/domain/economics/sale-economics";
import { logger } from "@polaris/observability/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import type { TenantRequestContextInput } from "../tenant-request-context";
import { createRpcRouter } from "./router";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const goalId = "0199c2d0-0000-7000-8000-0000000000a1";
const at = new Date("2026-10-14T12:00:00.000Z");
const range = { from: "2026-10-01", organizationId, to: "2026-10-31" };

const testBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

interface Client {
  goal: {
    cancel: (input: unknown) => Promise<unknown>;
    list: (input: unknown) => Promise<{ goals: unknown[] }>;
  };
  report: {
    periodSummary: (input: unknown) => Promise<PeriodSummaryReadModel>;
  };
}

function client(router: ReturnType<typeof createRpcRouter>) {
  const app = createServerApp({ rpcRouter: router });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, testBindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  return createORPCClient(link) as unknown as Client;
}

/** The order of what a request did: each transaction it opened and what ran in it. */
let steps: string[];
let role: string;
let transaction: TenantRequestTransaction;

async function tenant<T>(input: TenantRequestContextInput<T>): Promise<T> {
  steps.push(
    `open ${input.capability} ${input.isolationLevel ?? "read committed"}`
  );
  const identity: TenantRequestIdentity = {
    capability: input.capability,
    organizationId,
    role,
    userId: "verified-session-user",
  };
  return await input.operation(transaction, identity);
}

const generated = vi.fn(() => {
  steps.push("generate");
  return Promise.resolve(1);
});

const emptyResult = periodResult([], ["1500.00"]);
const summary = {
  daily: [],
  reads: {
    days: 0,
    adjustments: 0,
    cancellations: 0,
    items: 0,
    linkedExpenses: 0,
    operatingExpenses: 1,
    payments: 0,
    products: 0,
    returnLines: 0,
    sales: 0,
  },
  result: emptyResult,
};

/** The one row the database gives for a day with nothing in it. */
const EMPTY_DAY = {
  anticipation: "0",
  cogs: "0",
  date: "2026-10-01",
  discounts: "0",
  gross: "0",
  invalid: 0,
  lines: 0,
  linked: "0",
  linked_count: 0,
  operating: "0",
  operating_count: 0,
  processing: "0",
  returns: "0",
  sales: 0,
  surcharges: "0",
  units: "0",
  unknown_anticipation: 0,
  unknown_cost: 0,
  unknown_processing: 0,
  unknown_sales: 0,
};

/** A summary read that refuses `refusals` times before it answers. */
function summaryRead(refusals: number) {
  let left = refusals;
  return vi.fn(() => {
    steps.push("read summary");
    if (left > 0) {
      left -= 1;
      return Promise.reject(new ExpensesDueError());
    }
    return Promise.resolve(summary);
  });
}

const goalRow = {
  achievedValue: null,
  createdAt: at,
  endsOn: "2026-10-31",
  id: goalId,
  kind: "operating_result",
  name: "Outubro",
  organizationId,
  settledAt: null,
  startsOn: "2026-10-01",
  status: "active",
  target: "1000.00",
  updatedAt: at,
  version: 1,
};

const goalReads: PeriodReadCounts = {
  adjustments: 0,
  cancellations: 0,
  items: 0,
  linkedExpenses: 0,
  operatingExpenses: 1,
  payments: 0,
  returnLines: 0,
  sales: 0,
};

const reached: GoalProgress = {
  evaluation: {
    percent: "100.0",
    periodEnded: false,
    progress: "1000.00",
    reached: true,
  },
  goalId,
  settlement: "completed",
  version: 1,
};

/** An evaluation that says `due` times that a recurring expense is missing before it measures. */
function goalEvaluation(due: number) {
  let left = due;
  return vi.fn(
    (
      _transaction: unknown,
      _identity: unknown,
      onRead?: (reads: PeriodReadCounts) => void
    ): Promise<ActiveGoalsEvaluation> => {
      steps.push("evaluate");
      if (left > 0) {
        left -= 1;
        return Promise.resolve({
          expensesDue: true,
          goals: [goalRow],
          paused: [],
          progress: [],
        });
      }
      onRead?.(goalReads);
      return Promise.resolve({
        goals: [goalRow],
        paused: [],
        progress: [reached],
      });
    }
  );
}

const settle = vi.fn(() => {
  steps.push("settle");
  return Promise.resolve([goalId]);
});
const cancel = vi.fn(() => {
  steps.push("cancel");
  return Promise.resolve({ changed: true, goal: goalRow });
});

function goalRouter(evaluate: ReturnType<typeof goalEvaluation>) {
  return createRpcRouter({
    generateDueExpenses: generated,
    goalRepository: {
      cancelGoal: cancel,
      evaluateActiveGoals: evaluate,
      listGoals: () => Promise.resolve([goalRow]),
      listPausedGoalIds: () => Promise.resolve([]),
      settleGoals: settle,
    },
    withTenantRequestContext: tenant,
  });
}

function reportRouter(read?: ReturnType<typeof summaryRead>) {
  return createRpcRouter({
    generateDueExpenses: generated,
    ...(read ? { readPeriodSummary: read } : {}),
    withTenantRequestContext: tenant,
  });
}

beforeEach(() => {
  steps = [];
  role = "owner";
  transaction = {} as TenantRequestTransaction;
  generated.mockClear();
  settle.mockClear();
  cancel.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const READ = "open report:read repeatable read";
const GENERATE = "open expense:create read committed";
const EVALUATE = "open goal:manage repeatable read";
const WRITE_GOAL = "open goal:manage read committed";

describe("report.periodSummary with a recurring expense due", () => {
  it("generates in a transaction of its own and answers from a new snapshot, recorded once", async () => {
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);

    const answer = await client(
      reportRouter(summaryRead(1))
    ).report.periodSummary(range);

    expect(steps).toEqual([
      READ,
      "read summary",
      GENERATE,
      "generate",
      READ,
      "read summary",
    ]);
    expect(answer.chain.operatingExpenses).toBe("1500.00");
    expect(
      info.mock.calls.filter(([name]) => name === "report_period_summary_read")
    ).toHaveLength(1);
  });

  it("answers no number when one is still due after two generations", async () => {
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const read = summaryRead(Number.POSITIVE_INFINITY);

    await expect(
      client(reportRouter(read)).report.periodSummary(range)
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });

    expect(read).toHaveBeenCalledTimes(3);
    expect(generated).toHaveBeenCalledTimes(2);
    expect(
      info.mock.calls.filter(([name]) => name === "report_period_summary_read")
    ).toHaveLength(0);
  });

  it("answers no number when the generation fails", async () => {
    generated.mockRejectedValueOnce(new Error("connection lost"));
    const read = summaryRead(1);

    await expect(
      client(reportRouter(read)).report.periodSummary(range)
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });

    expect(read).toHaveBeenCalledTimes(1);
  });

  it("lets a role that cannot generate read, without asking the rules nor generating", async () => {
    role = "seller";
    const select = vi.fn();
    transaction = {
      execute: () => Promise.resolve({ rows: [EMPTY_DAY] }),
      select,
    } as unknown as TenantRequestTransaction;

    await client(reportRouter()).report.periodSummary({
      ...range,
      to: range.from,
    });

    expect(steps).toEqual([READ]);
    expect(select).not.toHaveBeenCalled();
    expect(generated).not.toHaveBeenCalled();
  });
});

describe("goals with a recurring expense due", () => {
  it("lists: generates before settling, and counts only the evaluation it used", async () => {
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);

    await client(goalRouter(goalEvaluation(1))).goal.list({ organizationId });

    expect(steps).toEqual([
      EVALUATE,
      "evaluate",
      GENERATE,
      "generate",
      EVALUATE,
      "evaluate",
      WRITE_GOAL,
      "settle",
    ]);
    expect(info).toHaveBeenCalledWith(
      "goal_list_read",
      expect.objectContaining({
        measuredPeriods: 1,
        reads: goalReads,
      })
    );
  });

  it("lists: a generation that fails is an error and settles nothing", async () => {
    generated.mockRejectedValueOnce(new Error("connection lost"));

    await expect(
      client(goalRouter(goalEvaluation(1))).goal.list({ organizationId })
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });

    expect(settle).not.toHaveBeenCalled();
  });

  it("lists: still due after two generations is an error and settles nothing", async () => {
    await expect(
      client(goalRouter(goalEvaluation(Number.POSITIVE_INFINITY))).goal.list({
        organizationId,
      })
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });

    expect(generated).toHaveBeenCalledTimes(2);
    expect(settle).not.toHaveBeenCalled();
  });

  it("cancels: generates before the settlement that comes first", async () => {
    await client(goalRouter(goalEvaluation(1))).goal.cancel({
      expectedVersion: 1,
      id: goalId,
      organizationId,
    });

    expect(steps).toEqual([
      EVALUATE,
      "evaluate",
      GENERATE,
      "generate",
      EVALUATE,
      "evaluate",
      WRITE_GOAL,
      "settle",
      WRITE_GOAL,
      "cancel",
    ]);
  });

  it("cancels: nothing is settled nor cancelled when the generation fails", async () => {
    generated.mockRejectedValueOnce(new Error("connection lost"));

    await expect(
      client(goalRouter(goalEvaluation(1))).goal.cancel({
        expectedVersion: 1,
        id: goalId,
        organizationId,
      })
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });

    expect(settle).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });
});
