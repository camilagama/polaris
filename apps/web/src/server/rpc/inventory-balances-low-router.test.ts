import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import { createRpcRouter } from "./router";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const identity = {
  capability: "inventory:read",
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
}

type Overrides = NonNullable<Parameters<typeof createRpcRouter>[0]>;

function createClient(overrides: Record<string, unknown>) {
  const app = createServerApp({
    rpcRouter: createRpcRouter(overrides as unknown as Overrides),
  });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, testBindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  return createORPCClient(link) as unknown as {
    inventory: {
      listBalances: (input: unknown) => Promise<{
        entries: Record<string, unknown>[];
        nextCursor: string | null;
      }>;
    };
  };
}

describe("inventory.listBalances with the low filter", () => {
  it("forwards stock low with the other filters and the server's own context", async () => {
    const listInventoryBalances = vi.fn(
      async (
        _transaction: unknown,
        _identity: typeof identity,
        _options: unknown
      ) => ({ entries: [], nextCursor: null })
    );
    let observedCapability = "";
    const client = createClient({
      listInventoryBalances,
      withTenantRequestContext: (request: TenantContextRequest) => {
        observedCapability = request.capability;
        return request.operation({}, identity);
      },
    });

    await client.inventory.listBalances({
      cursor: "abc",
      limit: 20,
      organizationId,
      productStatus: "all",
      stock: "low",
    });

    expect(observedCapability).toBe("inventory:read");
    expect(listInventoryBalances).toHaveBeenCalledWith({}, identity, {
      cost: "all",
      cursor: "abc",
      includeArchived: true,
      limit: 20,
      query: null,
      stock: "low",
    });
  });

  it("keeps rejecting a stock value outside the enum", async () => {
    const listInventoryBalances = vi.fn();
    const client = createClient({
      listInventoryBalances,
      withTenantRequestContext: (request: TenantContextRequest) =>
        request.operation({}, identity),
    });

    await expect(
      client.inventory.listBalances({ organizationId, stock: "almost_low" })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(listInventoryBalances).not.toHaveBeenCalled();
  });
});
