import { call, ORPCError } from "@orpc/server";
import { ProviderRejectedError } from "@polaris/billing/provider-port";
import type { OwnerPlanRecord } from "@polaris/db/billing-store";
import type { OwnerPlanTenantFacts } from "@polaris/db/plan-read-repository";
import {
  INITIAL_PLAN_CATALOG,
  resolveEntitlements,
} from "@polaris/domain/billing/entitlements";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkerBindings } from "../environment";
import { createBillingRpcHandlers } from "./billing-handlers";

const ORGANIZATION_ID = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const USER_ID = "verified-session-user";
const NOW = new Date("2026-10-12T12:00:00.000Z");

const bindings = {
  BETTER_AUTH_SECRET: "a".repeat(32),
  BILLING_HYPERDRIVE: { connectionString: "postgresql://billing.invalid/db" },
  BILLING_PAYER_KEY: "b".repeat(32),
  BILLING_SELF_SERVICE_ENABLED: "true",
} as unknown as WorkerBindings;

const context = {
  bindings,
  request: new Request("https://polaris.example.invalid/rpc"),
  requestId: "0199c2d0-0000-7000-8000-0000000000c3",
};

const facts: OwnerPlanTenantFacts = {
  entitlements: resolveEntitlements({
    catalog: INITIAL_PLAN_CATALOG,
    facts: { accessEndsAt: null, state: "free" },
    now: NOW,
  }),
  kept: { historyMonths: 3, products: 12, sales: 140 },
  prices: [{ amount: "24.90", id: "pro-1", intervalMonths: 1, planId: "pro" }],
  proEntitlements: INITIAL_PLAN_CATALOG.pro,
  usage: {
    freeable: { products: 0, variants: 0 },
    goals: 0,
    images: 0,
    variants: 0,
  },
};

const trialSetupRecord: OwnerPlanRecord = {
  accessEndsAt: null,
  cancelAtPeriodEnd: false,
  currentChargeAmount: null,
  cycleMonths: 1,
  firstChargeAmount: null,
  firstChargeAt: null,
  firstChargeOn: null,
  pendingCycleMonths: null,
  priceAmount: "24.90",
  provider: "woovi",
  refundRequestedAt: null,
  revoked: null,
  state: "trial_setup",
  trialAvailable: false,
};

function setup(readOwnerPlan: () => Promise<OwnerPlanRecord>) {
  const store = {
    close: vi.fn(() => Promise.resolve()),
    readOwnerPlan: vi.fn(readOwnerPlan),
  };
  const toRpcError = vi.fn((error: unknown): never => {
    throw error;
  });
  const handlers = createBillingRpcHandlers({
    createBillingStore: (() => store) as never,
    now: () => NOW,
    providerPortOf: (() => ({ refundsEnabled: false })) as never,
    readOwnerPlanTenantFacts: vi.fn(async () => facts),
    toRpcError,
    withTenantRequestContext: (async (input: {
      operation: (transaction: unknown, identity: unknown) => Promise<unknown>;
    }) =>
      await input.operation(
        {},
        {
          capability: "billing:manage",
          organizationId: ORGANIZATION_ID,
          role: "owner",
          userId: USER_ID,
        }
      )) as never,
  });
  return { handlers, store };
}

function logLineOf(first: unknown): Record<string, unknown> {
  if (typeof first === "string") {
    try {
      return JSON.parse(first) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return typeof first === "object" && first !== null
    ? (first as Record<string, unknown>)
    : {};
}

const readPlanInput = { organizationId: ORGANIZATION_ID };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the plan of a subscription that is being set up", () => {
  it("shows the method of its provider, as for a running one", async () => {
    const { handlers } = setup(async () => trialSetupRecord);
    const plan = await call(handlers.readPlan, readPlanInput, { context });
    expect(plan.state).toBe("trial_setup");
    expect(plan.method).toBe("pix_automatic");
  });
});

describe("the status of a provider's refusal in the log", () => {
  function refusedLogs() {
    const spies = [
      vi.spyOn(console, "error").mockImplementation(() => undefined),
      vi.spyOn(console, "info").mockImplementation(() => undefined),
      vi.spyOn(console, "log").mockImplementation(() => undefined),
      vi.spyOn(console, "warn").mockImplementation(() => undefined),
    ];
    return () =>
      spies
        .flatMap((spy) => spy.mock.calls.map(([first]) => first))
        .map((first) => logLineOf(first))
        .find((line) => line.event === "billing_unavailable_refused");
  }

  async function refuse(status: number) {
    const lineOf = refusedLogs();
    const { handlers } = setup(() =>
      Promise.reject(new ProviderRejectedError(status, "subscription.get"))
    );
    await expect(
      call(handlers.readPlan, readPlanInput, { context })
    ).rejects.toBeInstanceOf(ORPCError);
    return lineOf();
  }

  it.each([100, 400, 599])(
    "keeps the HTTP status %i with the operation",
    async (status) => {
      expect(await refuse(status)).toMatchObject({
        errorCode: "provider_rejected",
        httpStatus: status,
        providerOperation: "subscription.get",
      });
    }
  );

  it.each([99, 600, 0, 1.5])(
    "keeps nothing of a status that is not an HTTP one (%s)",
    async (status) => {
      const line = await refuse(status);
      expect(line).toMatchObject({ errorCode: "provider_rejected" });
      expect(line).not.toHaveProperty("httpStatus");
      expect(line).not.toHaveProperty("providerOperation");
    }
  );
});
