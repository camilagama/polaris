import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "@polaris/db/tenant-transaction";
import { describe, expect, it } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import type { TenantRequestContextInput } from "../tenant-request-context";
import { createRpcRouter } from "./router";

const requestedOrganizationId = "0199c2d0-0000-7000-8000-0000000000f9";
const variantA = "0199c2d0-0000-7000-8000-0000000000a1";
const identity: TenantRequestIdentity = {
  capability: "product:update",
  organizationId: "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0",
  role: "owner",
  userId: "verified-session-user",
};
const selection = {
  limit: 50,
  liveVariants: 55,
  phase: "adapting" as const,
  selectedVariantIds: [variantA],
  windowEndsAt: null,
};

const testBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

function setup() {
  const requested: string[] = [];
  const router = createRpcRouter({
    planRepository: {
      readOperationalSelection: () => Promise.resolve(selection),
      selectOperationalVariants: () => Promise.resolve(selection),
    },
    withTenantRequestContext: async <T>(
      input: TenantRequestContextInput<T>
    ): Promise<T> => {
      requested.push(input.requestedOrganizationId);
      return await input.operation({} as TenantRequestTransaction, identity);
    },
  });
  const app = createServerApp({ rpcRouter: router });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, testBindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  const client = createORPCClient(link) as unknown as {
    plan: {
      operationalSelection: (input: unknown) => Promise<unknown>;
      selectOperationalVariants: (input: unknown) => Promise<unknown>;
    };
  };
  return { client, requested };
}

describe("plan RPCs hand the tenant context the organization the call names", () => {
  it("reads under the organization the call names, for the tenant context to authorize", async () => {
    const { client, requested } = setup();

    await client.plan.operationalSelection({
      organizationId: requestedOrganizationId,
    });

    expect(requested).toEqual([requestedOrganizationId]);
  });

  it("chooses under the organization the call names, for the tenant context to authorize", async () => {
    const { client, requested } = setup();

    await client.plan.selectOperationalVariants({
      organizationId: requestedOrganizationId,
      variantIds: [variantA],
    });

    expect(requested).toEqual([requestedOrganizationId]);
  });
});
