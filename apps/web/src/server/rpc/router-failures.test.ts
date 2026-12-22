import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { ProductDescriptionError } from "@polaris/domain/catalog/product";
import { MoneyLimitError } from "@polaris/domain/money/money";
import { describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import { createRpcRouter } from "./router";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const productId = "0199c2d0-0000-7000-8000-000000000003";
const identity = {
  capability: "product:update",
  organizationId,
  role: "owner",
  userId: "verified-session-user",
};
const session = { user: { emailVerified: true, id: "session-user-17" } };
const bindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

type Overrides = NonNullable<Parameters<typeof createRpcRouter>[0]>;

function client(overrides: Record<string, unknown>) {
  const app = createServerApp({
    rpcRouter: createRpcRouter({
      withTenantRequestContext: (input: {
        operation: (
          transaction: unknown,
          authorized: typeof identity
        ) => Promise<unknown>;
      }) => input.operation({}, identity),
      ...overrides,
    } as unknown as Overrides),
  });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, bindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  return createORPCClient(link) as unknown as {
    organization: { createInitial: (input: unknown) => Promise<unknown> };
    product: { update: (input: unknown) => Promise<unknown> };
  };
}

describe("the refusals the caller can correct", () => {
  it.each([
    ["a description the store cannot keep", new ProductDescriptionError()],
    ["an amount above the limit", new MoneyLimitError()],
  ])("answers %s as a bad request with its reason", async (_label, error) => {
    await expect(
      client({
        updateProduct: () => Promise.reject(error),
      }).product.update({
        categoryId: null,
        description: "Algodão",
        expectedVersion: 1,
        id: productId,
        name: "Camiseta",
        organizationId,
      })
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      data: { reason: error.code },
    });
  });
});

describe("organization.createInitial", () => {
  it.each([
    ["created", () => Promise.resolve(), "fulfilled"],
    ["refused", () => Promise.reject(new Error("database_down")), "rejected"],
  ])(
    "closes its onboarding connection when the store is %s",
    async (_label, outcome, settled) => {
      const end = vi.fn(() => Promise.resolve());

      const [answer] = await Promise.allSettled([
        client({
          createInitialOrganization: async () => {
            await outcome();
            return {
              created: true,
              organization: {
                id: organizationId,
                name: "Polaris",
                status: "active",
                timezone: "America/Sao_Paulo",
              },
            };
          },
          createOnboardingDatabase: () => ({ db: {}, pool: { end } }),
          withAuthenticatedRequestContext: (input: {
            operation: (
              database: unknown,
              current: typeof session
            ) => Promise<unknown>;
          }) => input.operation({}, session),
        }).organization.createInitial({
          name: "Polaris",
          timezone: "America/Sao_Paulo",
        }),
      ]);

      expect(answer.status).toBe(settled);
      expect(end).toHaveBeenCalledOnce();
    }
  );
});
