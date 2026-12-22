import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import { createRpcRouter } from "./router";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const variantId = "0199c2d0-0000-7000-8000-000000000002";
const identity = {
  capability: "inventory:adjust",
  organizationId,
  role: "owner",
  userId: "verified-session-user",
};

interface TenantContextRequest {
  operation: (
    transaction: unknown,
    authorizedIdentity: typeof identity
  ) => Promise<unknown>;
}

const testBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

function createInventoryClient(overrides: Record<string, unknown>) {
  const router = createRpcRouter({
    ...overrides,
    withTenantRequestContext: (request: TenantContextRequest) =>
      request.operation({}, identity),
  } as unknown as Parameters<typeof createRpcRouter>[0]);
  const app = createServerApp({ rpcRouter: router });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, testBindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  return createORPCClient(link) as unknown as {
    inventory: {
      inventoryCount: (input: unknown) => Promise<{
        movement: { commandIndex: number };
      }>;
    };
  };
}

const countInput = {
  commandId: "0199c2d0-0000-7000-8000-000000000007",
  commandVersion: 1,
  expectedVersion: 1,
  occurredOn: "2026-10-09",
  organizationId,
  physicalQuantity: 4,
  variantId,
};

const movement = {
  commandId: countInput.commandId,
  commandIndex: 3,
  commandVersion: 1,
  createdAt: new Date("2026-10-09T12:00:00.000Z"),
  expectedVersion: 1,
  id: "0199c2d0-0000-7000-8000-000000000008",
  movementType: "inventory_count" as const,
  occurredOn: countInput.occurredOn,
  organizationId,
  physicalQuantity: 4,
  productId: "0199c2d0-0000-7000-8000-000000000001",
  quantityDelta: 1,
  unitCost: "12.340000",
  variantId,
};

const balance = {
  movingAverageCost: "12.340000",
  quantity: 4,
  variantId,
  version: 2,
};

describe("inventory.inventoryCount: what the handler passes on and what it answers", () => {
  it("hands the valuation cost of the count to the repository", async () => {
    const inventoryCount = vi.fn(async () => ({
      balance,
      movement,
      replayed: false,
    }));
    await createInventoryClient({ inventoryCount }).inventory.inventoryCount({
      ...countInput,
      valuationUnitCost: "12.34",
    });
    expect(inventoryCount).toHaveBeenCalledWith(
      {},
      identity,
      expect.objectContaining({ valuationUnitCost: "12.34" })
    );
  });

  it("answers with the position of the movement in its command", async () => {
    const answer = await createInventoryClient({
      inventoryCount: async () => ({ balance, movement, replayed: false }),
    }).inventory.inventoryCount(countInput);
    expect(answer.movement.commandIndex).toBe(3);
  });
});
