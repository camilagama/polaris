import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { PeriodSummaryReadModel } from "@polaris/contracts";
import { ExpensesDueError } from "@polaris/db/economics-repository";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "@polaris/db/tenant-transaction";
import { periodResult } from "@polaris/domain/economics/sale-economics";
import { beforeEach, describe, expect, it } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import type { TenantRequestContextInput } from "../tenant-request-context";
import { createRpcRouter } from "./router";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const SESSION = "session=owner";

const testBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

interface Client {
  report: {
    periodSummary: (input: unknown) => Promise<PeriodSummaryReadModel>;
  };
}

interface Expense {
  amount: string;
  organizationId: string;
}

/** The expenses the database holds. */
let committed: Expense[];

/**
 * Stands for the real request context: with no session, no database or a store that is not the person's, nothing
 * runs; what an operation writes is kept only in its own transaction and only when it ends well.
 */
async function tenant<T>(input: TenantRequestContextInput<T>): Promise<T> {
  if (input.request.headers.get("cookie") !== SESSION) {
    throw new Error("no session");
  }
  if (input.bindings.HYPERDRIVE !== testBindings.HYPERDRIVE) {
    throw new Error("no database");
  }
  if (input.requestedOrganizationId !== organizationId) {
    throw new Error("not a member");
  }
  const identity: TenantRequestIdentity = {
    capability: input.capability,
    organizationId: input.requestedOrganizationId,
    role: "owner",
    userId: "verified-session-user",
  };
  const written: Expense[] = [];
  const result = await input.operation(
    { written } as unknown as TenantRequestTransaction,
    identity
  );
  committed.push(...written);
  return result;
}

function router() {
  return createRpcRouter({
    generateDueExpenses: (transaction, identity) => {
      (transaction as unknown as { written: Expense[] }).written.push({
        amount: "1500.00",
        organizationId: identity.organizationId,
      });
      return Promise.resolve(1);
    },
    readPeriodSummary: (_transaction, identity) => {
      const amounts = committed
        .filter((row) => row.organizationId === identity.organizationId)
        .map((row) => row.amount);
      if (amounts.length === 0) {
        return Promise.reject(new ExpensesDueError());
      }
      return Promise.resolve({
        daily: [],
        reads: {
          adjustments: 0,
          cancellations: 0,
          days: 0,
          items: 0,
          linkedExpenses: 0,
          operatingExpenses: amounts.length,
          payments: 0,
          products: 0,
          returnLines: 0,
          sales: 0,
        },
        result: periodResult([], amounts),
      });
    },
    withTenantRequestContext: tenant,
  });
}

function client() {
  const app = createServerApp({ rpcRouter: router() });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, testBindings)),
    headers: {
      cookie: SESSION,
      origin: "https://polaris.example.invalid",
    },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  return createORPCClient(link) as unknown as Client;
}

beforeEach(() => {
  committed = [];
});

describe("Resultado com uma despesa recorrente vencida e ainda não gravada", () => {
  it("grava a despesa na loja de quem pediu e responde com ela na conta", async () => {
    const answer = await client().report.periodSummary({
      from: "2026-10-01",
      organizationId,
      to: "2026-10-31",
    });

    expect(answer.chain.operatingExpenses).toBe("1500.00");
    expect(committed).toEqual([{ amount: "1500.00", organizationId }]);
  });
});
