import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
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
const customerId = "0199c2d0-0000-7000-8000-000000000010";
const profileId = "0199c2d0-0000-7000-8000-000000000051";
const identity: TenantRequestIdentity = {
  capability: "customer:update",
  organizationId,
  role: "owner",
  userId: "verified-session-user",
};

const customerRow = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: new Date("2026-10-10T12:00:00.000Z"),
  email: "ana@example.com",
  id: customerId,
  name: "Ana Silva",
  notes: null,
  organizationId,
  phone: "+5511999990000",
  updatedAt: new Date("2026-10-10T12:00:00.000Z"),
  version: 1,
};

const profileRow = {
  archivedAt: null,
  createdAt: new Date("2026-10-11T12:00:00.000Z"),
  id: profileId,
  name: "Stone",
  organizationId,
  rules: [],
  updatedAt: new Date("2026-10-11T12:00:00.000Z"),
  version: 2,
};

const testBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

function createRpcClient(router: ReturnType<typeof createRpcRouter>) {
  const app = createServerApp({ rpcRouter: router });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, testBindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  return createORPCClient(link) as unknown as {
    customer: {
      get: (input: unknown) => Promise<unknown>;
      list: (input: unknown) => Promise<unknown>;
      update: (input: unknown) => Promise<unknown>;
    };
    paymentProfile: {
      update: (input: unknown) => Promise<unknown>;
    };
  };
}

function capabilityRecorder() {
  const seen: string[] = [];
  const run = async <T>(input: TenantRequestContextInput<T>): Promise<T> => {
    seen.push(input.capability);
    return await input.operation({} as TenantRequestTransaction, {
      ...identity,
      capability: input.capability,
    });
  };
  return { run, seen };
}

describe("capability required by the edit and read routes of customers and payment profiles", () => {
  it("asks organization:manage to edit a payment profile", async () => {
    const { run, seen } = capabilityRecorder();
    const updatePaymentProfile = vi.fn(async () => ({
      changed: true,
      profile: profileRow,
    }));
    const client = createRpcClient(
      createRpcRouter({
        updatePaymentProfile,
        withTenantRequestContext: run,
      })
    );

    await client.paymentProfile.update({
      expectedVersion: 2,
      id: profileId,
      name: "Stone",
      organizationId,
      rules: [
        {
          anticipationFee: {
            fixedAmount: null,
            mode: "unknown",
            percentage: null,
          },
          expectedSettlementDays: 14,
          installmentPlan: "issuer",
          installments: 3,
          method: "credit_card",
          processingFee: {
            fixedAmount: "0.50",
            mode: "fixed_and_percentage",
            percentage: "2.5",
          },
        },
      ],
    });

    expect(seen).toEqual(["organization:manage"]);
    expect(updatePaymentProfile).toHaveBeenCalledTimes(1);
  });

  it("asks customer:update to edit a customer", async () => {
    const { run, seen } = capabilityRecorder();
    const updateCustomer = vi.fn(async () => ({
      changed: true,
      customer: customerRow,
    }));
    const client = createRpcClient(
      createRpcRouter({
        updateCustomer,
        withTenantRequestContext: run,
      })
    );

    await client.customer.update({
      email: "ana@example.com",
      expectedVersion: 1,
      id: customerId,
      name: "Ana Silva",
      notes: null,
      organizationId,
      phone: "+5511999990000",
    });

    expect(seen).toEqual(["customer:update"]);
    expect(updateCustomer).toHaveBeenCalledTimes(1);
  });

  it("asks customer:update to list customers", async () => {
    const { run, seen } = capabilityRecorder();
    const listCustomers = vi.fn(async () => [
      { ...customerRow, lastPurchaseOn: null },
    ]);
    const client = createRpcClient(
      createRpcRouter({
        listCustomers,
        withTenantRequestContext: run,
      })
    );

    await client.customer.list({ organizationId, status: "active" });

    expect(seen).toEqual(["customer:update"]);
    expect(listCustomers).toHaveBeenCalledTimes(1);
  });

  it("asks customer:update to open a customer", async () => {
    const { run, seen } = capabilityRecorder();
    const getCustomer = vi.fn(async () => ({
      ...customerRow,
      summary: {
        lastPurchaseOn: null,
        purchaseCount: 0,
        totalSpent: "0.00",
      },
    }));
    const client = createRpcClient(
      createRpcRouter({
        getCustomer,
        withTenantRequestContext: run,
      })
    );

    await client.customer.get({ id: customerId, organizationId });

    expect(seen).toEqual(["customer:update"]);
    expect(getCustomer).toHaveBeenCalledTimes(1);
  });
});
