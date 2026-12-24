import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { describe, expect, it } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import { createRpcRouter } from "./router";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const identity = {
  capability: "sale:read",
  organizationId,
  role: "owner",
  userId: "verified-session-user",
};
const testBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

type Overrides = NonNullable<Parameters<typeof createRpcRouter>[0]>;

const sale = {
  cancelledAt: null,
  confirmedAt: new Date("2026-10-13T18:30:01.000Z"),
  customerId: null,
  customerName: null,
  hasReturns: false,
  id: "0199c2d0-0000-7000-8000-000000000004",
  itemCount: 3,
  occurredAt: new Date("2026-10-13T18:30:00.000Z"),
  occurredOn: "2026-10-13",
  paymentMethod: "pix",
  paymentMethods: ["pix"],
  status: "confirmed" as const,
  totalDue: "99.80",
};

async function listed(entry: Record<string, unknown>) {
  const router = createRpcRouter({
    listSales: async () => ({ hasMore: false, sales: [entry] }),
    withTenantRequestContext: (request: {
      operation: (
        transaction: unknown,
        authorized: typeof identity
      ) => Promise<unknown>;
    }) => request.operation({}, identity),
  } as unknown as Overrides);
  const app = createServerApp({ rpcRouter: router });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, testBindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  const client = createORPCClient(link) as unknown as {
    sale: {
      list: (input: unknown) => Promise<{ sales: Record<string, unknown>[] }>;
    };
  };
  const result = await client.sale.list({ organizationId });
  return result.sales[0];
}

describe("sale.list names the first item", () => {
  it("sends the stored label of the line through the contract", async () => {
    expect(
      await listed({ ...sale, firstItemLabel: "Relógio Ímã — Azul" })
    ).toMatchObject({ firstItemLabel: "Relógio Ímã — Azul", itemCount: 3 });
  });

  it("answers without the field, and not with an empty one, when the read has no label", async () => {
    const entry = await listed(sale);

    expect(entry).toMatchObject({ itemCount: 3 });
    expect(entry).not.toHaveProperty("firstItemLabel");
  });
});
