import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { GoalProgress } from "@polaris/db/goal-repository";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "@polaris/db/tenant-transaction";
import { describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import type { TenantRequestContextInput } from "../tenant-request-context";
import { createRpcRouter } from "./router";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const goalId = "0199c2d0-0000-7000-8000-0000000000a1";
const identity: TenantRequestIdentity = {
  capability: "goal:manage",
  organizationId,
  role: "owner",
  userId: "verified-session-user",
};
const at = new Date("2026-10-14T12:00:00.000Z");

const row = {
  achievedValue: null,
  createdAt: at,
  endsOn: "2026-10-31",
  id: goalId,
  kind: "net_sales",
  name: "Outubro",
  organizationId,
  settledAt: null,
  startsOn: "2026-10-01",
  status: "active",
  target: "1000.00",
  updatedAt: at,
  version: 1,
};

const testBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

interface GoalClient {
  goal: {
    cancel: (input: unknown) => Promise<unknown>;
    create: (input: unknown) => Promise<unknown>;
    list: (input: unknown) => Promise<{
      goals: {
        progress: {
          percent: string | null;
          periodEnded: boolean;
          reached: boolean;
          value: string;
        } | null;
      }[];
    }>;
    targetChanges: (input: unknown) => Promise<unknown>;
    update: (input: unknown) => Promise<unknown>;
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
  return createORPCClient(link) as unknown as GoalClient;
}

function tenantStub(onCall: (isolationLevel: string | undefined) => void) {
  return async <T>(input: TenantRequestContextInput<T>): Promise<T> => {
    onCall(input.isolationLevel);
    return await input.operation({} as TenantRequestTransaction, identity);
  };
}

const reached: GoalProgress = {
  evaluation: {
    percent: "112.5",
    periodEnded: true,
    progress: "1125.00",
    reached: true,
  },
  goalId,
  settlement: "completed",
  version: 1,
};

describe("goal RPCs: what the handlers pass on and what they answer", () => {
  it.each([
    [
      "create",
      (api: GoalClient) =>
        api.goal.create({
          endsOn: "2026-10-31",
          kind: "net_sales",
          organizationId,
          startsOn: "2026-10-01",
          target: "10",
        }),
    ],
    [
      "update",
      (api: GoalClient) =>
        api.goal.update({
          expectedVersion: 1,
          id: goalId,
          organizationId,
          target: "5",
        }),
    ],
    [
      "cancel",
      (api: GoalClient) =>
        api.goal.cancel({ expectedVersion: 1, id: goalId, organizationId }),
    ],
  ] as const)(
    "%s evaluates the active goals in a repeatable-read snapshot and settles and writes outside it",
    async (_action, run) => {
      const levels: (string | undefined)[] = [];
      await run(
        client(
          createRpcRouter({
            goalRepository: {
              cancelGoal: () => Promise.resolve({ changed: true, goal: row }),
              createGoal: () => Promise.resolve(row),
              evaluateActiveGoals: () =>
                Promise.resolve({
                  goals: [],
                  paused: [],
                  progress: [reached],
                }),
              settleGoals: () => Promise.resolve([goalId]),
              updateGoal: () => Promise.resolve({ changed: true, goal: row }),
            },
            withTenantRequestContext: tenantStub((level) => levels.push(level)),
          })
        )
      );
      expect(levels).toEqual(["repeatable read", undefined, undefined]);
    }
  );

  it("update hands the new name to the repository, and a null name clears it", async () => {
    const updateGoal = vi.fn(async () => ({ changed: true, goal: row }));
    const api = client(
      createRpcRouter({
        goalRepository: {
          evaluateActiveGoals: () =>
            Promise.resolve({ goals: [], paused: [], progress: [] }),
          updateGoal,
        },
        withTenantRequestContext: tenantStub(() => undefined),
      })
    );
    await api.goal.update({
      expectedVersion: 2,
      id: goalId,
      name: "Novembro",
      organizationId,
    });
    await api.goal.update({
      expectedVersion: 3,
      id: goalId,
      name: null,
      organizationId,
    });
    expect(updateGoal).toHaveBeenNthCalledWith(1, {}, identity, {
      expectedVersion: 2,
      id: goalId,
      name: "Novembro",
      requestId: expect.any(String),
      target: undefined,
    });
    expect(updateGoal).toHaveBeenNthCalledWith(2, {}, identity, {
      expectedVersion: 3,
      id: goalId,
      name: null,
      requestId: expect.any(String),
      target: undefined,
    });
  });

  it("update without a name leaves the name key out so the repository keeps it", async () => {
    const updateGoal = vi.fn(
      async (_transaction: unknown, _identity: unknown, _input: object) => ({
        changed: true,
        goal: row,
      })
    );
    await client(
      createRpcRouter({
        goalRepository: {
          evaluateActiveGoals: () =>
            Promise.resolve({ goals: [], paused: [], progress: [] }),
          updateGoal,
        },
        withTenantRequestContext: tenantStub(() => undefined),
      })
    ).goal.update({
      expectedVersion: 2,
      id: goalId,
      organizationId,
      target: "7",
    });
    expect(updateGoal.mock.calls[0]?.[2]).not.toHaveProperty("name");
  });

  it("targetChanges asks for the history of the goal, not of the organization", async () => {
    const listGoalTargetChanges = vi.fn(async () => []);
    await client(
      createRpcRouter({
        goalRepository: { listGoalTargetChanges },
        withTenantRequestContext: tenantStub(() => undefined),
      })
    ).goal.targetChanges({ id: goalId, organizationId });
    expect(listGoalTargetChanges).toHaveBeenCalledWith({}, identity, goalId);
  });

  it("listing shows apart a goal whose period ended and one that reached its target", async () => {
    const endedId = "0199c2d0-0000-7000-8000-0000000000b1";
    const reachedId = "0199c2d0-0000-7000-8000-0000000000b2";
    const answer = await client(
      createRpcRouter({
        goalRepository: {
          evaluateActiveGoals: () =>
            Promise.resolve({
              goals: [
                { ...row, id: endedId },
                { ...row, id: reachedId },
              ],
              paused: [],
              progress: [
                {
                  ...reached,
                  evaluation: {
                    percent: "40.0",
                    periodEnded: true,
                    progress: "400.00",
                    reached: false,
                  },
                  goalId: endedId,
                  settlement: null,
                },
                {
                  ...reached,
                  evaluation: {
                    percent: "112.5",
                    periodEnded: false,
                    progress: "1125.00",
                    reached: true,
                  },
                  goalId: reachedId,
                  settlement: null,
                },
              ],
            }),
          settleGoals: () => Promise.resolve([]),
        },
        withTenantRequestContext: tenantStub(() => undefined),
      })
    ).goal.list({ organizationId });
    expect(answer.goals.map((goal) => goal.progress)).toEqual([
      { percent: "40.0", periodEnded: true, reached: false, value: "400.00" },
      {
        percent: "112.5",
        periodEnded: false,
        reached: true,
        value: "1125.00",
      },
    ]);
  });
});
