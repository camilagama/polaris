import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ProductReadModel } from "@polaris/contracts";
import { describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import { createRpcRouter } from "./router";

const bindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

type Overrides = NonNullable<Parameters<typeof createRpcRouter>[0]>;

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const at = new Date("2026-10-14T12:00:00.000Z");
const VARIANTS = [{ listPrice: "49.90", sku: "A-1", values: ["Preta"] }];
const row = (n: number, extra: { variants?: typeof VARIANTS } = {}) => ({
  archivedAt: null,
  categoryId: null,
  createdAt: at,
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-00000000000${n}`,
  name: `Produto ${n}`,
  organizationId,
  updatedAt: at,
  variantsConfiguredAt: null,
  version: 1,
  ...extra,
});

function listWith(rows: ReturnType<typeof row>[]) {
  const listProducts = vi.fn(() => Promise.resolve(rows));
  const withTenantRequestContext = vi.fn(
    (input: {
      operation: (transaction: never, identity: unknown) => Promise<unknown>;
    }) =>
      input.operation({} as never, {
        capability: "catalog:read",
        organizationId,
        role: "owner",
        userId: "session-user",
      })
  );
  const app = createServerApp({
    rpcRouter: createRpcRouter({
      listProducts,
      withTenantRequestContext,
    } as unknown as Overrides),
  });
  const client = createORPCClient(
    new RPCLink({
      fetch: (request) => Promise.resolve(app.fetch(request, bindings)),
      headers: { origin: "https://polaris.example.invalid" },
      method: "POST",
      url: new URL("/rpc", "https://polaris.example.invalid"),
    })
  ) as unknown as {
    product: {
      list: (input: unknown) => Promise<{ products: ProductReadModel[] }>;
    };
  };
  return { client, listProducts, withTenantRequestContext };
}

describe("product.list and the variants", () => {
  it("asked withVariants, passes it on and answers them from the one read, under the catalog:read of the product's page", async () => {
    const { client, listProducts, withTenantRequestContext } = listWith([
      row(1, { variants: VARIANTS }),
    ]);
    const { products } = await client.product.list({
      organizationId,
      status: "archived",
      withVariants: true,
    });
    expect(products[0]?.variants).toEqual(VARIANTS);
    expect(listProducts).toHaveBeenCalledTimes(1);
    expect(listProducts).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ organizationId }),
      { status: "archived", withVariants: true }
    );
    expect(withTenantRequestContext).toHaveBeenCalledWith(
      expect.objectContaining({ capability: "catalog:read" })
    );
  });

  it("not asked, the read is the one of always and the answer has no such field", async () => {
    const { client, listProducts } = listWith([row(1)]);
    const { products } = await client.product.list({ organizationId });
    expect(products[0]).not.toHaveProperty("variants");
    expect(listProducts).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { status: "active" }
    );
  });
});
