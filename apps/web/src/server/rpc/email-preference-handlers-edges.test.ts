import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { describe, expect, it } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import type { TenantRequestContextInput } from "../tenant-request-context";
import { createRpcRouter } from "./router";

const organizationId = "org_7b9c212a";

const testBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

type Overrides = NonNullable<Parameters<typeof createRpcRouter>[0]>;

function createClient(seen: TenantRequestContextInput<unknown>[]) {
  const overrides = {
    readActivationPreference: () => Promise.resolve({ sent: 0, tips: true }),
    setActivationTips: () => Promise.resolve({ sent: 0, tips: false }),
    withTenantRequestContext: (input: TenantRequestContextInput<unknown>) => {
      seen.push(input);
      return input.operation({} as never, {
        capability: input.capability,
        organizationId: input.requestedOrganizationId,
        role: "owner",
        userId: "session-user",
      });
    },
  };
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
    account: {
      emailPreference: (input: unknown) => Promise<unknown>;
      setTips: (input: unknown) => Promise<unknown>;
    };
  };
}

describe("account.emailPreference and account.setTips: what they ask of the tenant context", () => {
  it("name the store of the input and carry the request and the bindings of the call", async () => {
    const seen: TenantRequestContextInput<unknown>[] = [];
    const client = createClient(seen);
    await client.account.emailPreference({ organizationId });
    await client.account.setTips({ on: false, organizationId });
    expect(seen).toHaveLength(2);
    for (const input of seen) {
      expect(input.requestedOrganizationId).toBe(organizationId);
      expect(input.bindings).toBe(testBindings);
      expect(input.request).toBeInstanceOf(Request);
    }
    expect(new URL(seen[0]?.request.url ?? "").pathname).toBe(
      "/rpc/account/emailPreference"
    );
    expect(new URL(seen[1]?.request.url ?? "").pathname).toBe(
      "/rpc/account/setTips"
    );
  });
});
