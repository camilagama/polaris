import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import { createRpcRouter } from "./router";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const customerId = "0199c2d0-0000-7000-8000-000000000071";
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

interface TenantContextRequest {
  capability: string;
  operation: (
    transaction: unknown,
    authorizedIdentity: typeof identity
  ) => Promise<unknown>;
  requestedOrganizationId: string;
}

type Overrides = NonNullable<Parameters<typeof createRpcRouter>[0]>;

function setup() {
  const listSales = vi.fn(
    async (_transaction: unknown, _identity: unknown, _options: unknown) => ({
      hasMore: false,
      sales: [],
    })
  );
  const withTenantRequestContext = vi.fn((request: TenantContextRequest) =>
    request.operation({}, identity)
  );
  const app = createServerApp({
    rpcRouter: createRpcRouter({
      listSales,
      withTenantRequestContext,
    } as unknown as Overrides),
  });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, testBindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  const client = createORPCClient(link) as unknown as {
    sale: { list: (input: unknown) => Promise<unknown> };
  };
  return { client, listSales, withTenantRequestContext };
}

describe("sale.list of one customer", () => {
  it("passes the ID to the repository under sale:read and the organization of the session", async () => {
    const { client, listSales, withTenantRequestContext } = setup();
    await client.sale.list({ customerId, organizationId });
    expect(listSales.mock.calls[0]?.[1]).toBe(identity);
    expect(listSales.mock.calls[0]?.[2]).toEqual({
      customerId,
      limit: 50,
      offset: 0,
    });
    expect(withTenantRequestContext.mock.calls[0]?.[0]).toMatchObject({
      capability: "sale:read",
      requestedOrganizationId: organizationId,
    });
  });

  it("refuses an ID that is not one before reading anything", async () => {
    const { client, listSales } = setup();
    await expect(
      client.sale.list({ customerId: "Ana", organizationId })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(listSales).not.toHaveBeenCalled();
  });
});
