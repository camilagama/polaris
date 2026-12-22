import type {
  AuthorizedTenantTransactionInput,
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "@polaris/db/tenant-transaction";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTenantRequestContext,
  type TenantRequestContextDependencies,
  type TenantRequestContextInput,
} from "./tenant-request-context";

const NOW = new Date("2026-11-19T02:50:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

const transaction = {} as TenantRequestTransaction;
const identity: TenantRequestIdentity = {
  capability: "sale:create",
  organizationId: "org-1",
  role: "owner",
  userId: "user-1",
};

async function run(
  overrides: Partial<TenantRequestContextInput<string>> = {}
): Promise<{
  asked: AuthorizedTenantTransactionInput | undefined;
  operation: TenantRequestContextInput<string>["operation"];
}> {
  const database = { db: {}, pool: { end: vi.fn(), query: vi.fn() } };
  let asked: AuthorizedTenantTransactionInput | undefined;
  const context = createTenantRequestContext({
    createAuth: (() => ({
      api: {
        getSession: async () => ({
          session: { createdAt: new Date(NOW), id: "session-1" },
          user: { id: "user-1" },
        }),
      },
    })) as unknown as TenantRequestContextDependencies["createAuth"],
    createAuthDatabase: (() =>
      database) as unknown as TenantRequestContextDependencies["createAuthDatabase"],
    createDatabase: (() =>
      database) as unknown as TenantRequestContextDependencies["createDatabase"],
    withAuthorizedTenantTransaction: (async (
      _database: unknown,
      input: AuthorizedTenantTransactionInput,
      work: TenantRequestContextInput<string>["operation"]
    ) => {
      asked = input;
      return await work(transaction, identity);
    }) as TenantRequestContextDependencies["withAuthorizedTenantTransaction"],
  });
  const operation = vi.fn(async () => "done");
  await context({
    bindings: {
      AUTH_HYPERDRIVE: { connectionString: "postgresql://auth.invalid/neondb" },
      BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
      BETTER_AUTH_SECRET: "a".repeat(32),
      HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
    },
    capability: "sale:create",
    operation,
    request: new Request("https://polaris.example.invalid/rpc"),
    requestedOrganizationId: "org-1",
    ...overrides,
  });
  return { asked, operation };
}

describe("what the request context forwards to the tenant transaction", () => {
  it("authorizes the capability the procedure asked for", async () => {
    const { asked } = await run({ capability: "sale:create" });

    expect(asked?.capability).toBe("sale:create");
  });

  it("opens the transaction with the isolation level the procedure asked for", async () => {
    const { asked } = await run({ isolationLevel: "repeatable read" });

    expect(asked?.isolationLevel).toBe("repeatable read");
  });

  it("hands a fresh-session operation the identity the transaction authorized", async () => {
    const { operation } = await run({ requireFreshSession: true });

    expect(operation).toHaveBeenCalledWith(transaction, identity);
  });
});
