import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import { TenantRequestContextError } from "../request-context-error";
import type { TenantRequestContextInput } from "../tenant-request-context";
import { createRpcRouter } from "./router";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const serverOrganizationId = "0f5d6f7e-5a39-4a53-8a0c-0b8d2b0f6a11";

const baseBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

type Overrides = NonNullable<Parameters<typeof createRpcRouter>[0]>;

function createClient(
  overrides: Record<string, unknown>,
  bindings: WorkerBindings = {
    ...baseBindings,
    BILLING_SELF_SERVICE_ENABLED: "true",
  }
) {
  const app = createServerApp({
    rpcRouter: createRpcRouter(overrides as unknown as Overrides),
  });
  const link = new RPCLink({
    fetch: (request) => Promise.resolve(app.fetch(request, bindings)),
    headers: { origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  return createORPCClient(link) as unknown as {
    organization: {
      closureFacts: (input: unknown) => Promise<{ renewal: string }>;
    };
  };
}

function tenant(seen: string[] = []) {
  return (input: TenantRequestContextInput<unknown>) => {
    seen.push(input.capability);
    return input.operation({} as never, {
      capability: input.capability,
      organizationId: serverOrganizationId,
      role: "owner",
      userId: "session-user-17",
    });
  };
}

describe("organization.closureFacts", () => {
  it("answers none only when the billing role says there is no renewal, for the server's organization, with the owner's capability", async () => {
    const seen: string[] = [];
    const readNoRenewal = vi.fn(() => Promise.resolve(true));
    const client = createClient({
      readNoRenewal,
      withTenantRequestContext: tenant(seen),
    });

    await expect(
      client.organization.closureFacts({ organizationId })
    ).resolves.toEqual({ renewal: "none" });
    expect(seen).toEqual(["organization:close"]);
    expect(readNoRenewal).toHaveBeenCalledWith(
      expect.anything(),
      serverOrganizationId
    );
  });

  it("answers unknown_or_present when the billing role does not say none", async () => {
    const client = createClient({
      readNoRenewal: () => Promise.resolve(false),
      withTenantRequestContext: tenant(),
    });

    await expect(
      client.organization.closureFacts({ organizationId })
    ).resolves.toEqual({ renewal: "unknown_or_present" });
  });

  it.each([
    ["off", baseBindings],
    [
      "anything but true",
      { ...baseBindings, BILLING_SELF_SERVICE_ENABLED: "1" },
    ],
  ] as const)(
    "answers unknown_or_present, asking billing nothing, with the flag %s",
    async (_name, bindings) => {
      const readNoRenewal = vi.fn(() => Promise.resolve(true));
      const client = createClient(
        { readNoRenewal, withTenantRequestContext: tenant() },
        bindings
      );

      await expect(
        client.organization.closureFacts({ organizationId })
      ).resolves.toEqual({ renewal: "unknown_or_present" });
      expect(readNoRenewal).not.toHaveBeenCalled();
    }
  );

  it("refuses a member who is not the owner, and reads nothing from billing", async () => {
    const readNoRenewal = vi.fn(() => Promise.resolve(true));
    const client = createClient({
      readNoRenewal,
      withTenantRequestContext: () =>
        Promise.reject(new TenantRequestContextError("session_required")),
    });

    await expect(
      client.organization.closureFacts({ organizationId })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(readNoRenewal).not.toHaveBeenCalled();
  });
});
