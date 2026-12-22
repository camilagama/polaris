import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { DeviceLimitError } from "@polaris/db/device-repository";
import { isUuid } from "@polaris/domain/ids/uuid";
import { logger } from "@polaris/observability/logger";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import { createRpcRouter } from "./router";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const session = {
  session: {
    createdAt: new Date("2026-11-19T02:50:00.000Z"),
    id: "session-row-17",
  },
  user: { emailVerified: true, id: "session-user-17" },
};
const identity = {
  capability: "offline:manage",
  organizationId,
  role: "owner",
  userId: "session-user-17",
};
const bindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  OFFLINE_LEASE_SECRET: "s".repeat(40),
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

type Overrides = NonNullable<Parameters<typeof createRpcRouter>[0]>;

function createClient(
  overrides: Record<string, unknown>,
  headers: Record<string, string> = {},
  onResponse: (response: Response) => void = () => undefined
) {
  const app = createServerApp({
    rpcRouter: createRpcRouter(overrides as unknown as Overrides),
  });
  const link = new RPCLink({
    fetch: async (request) => {
      const response = await app.fetch(request, bindings);
      onResponse(response);
      return response;
    },
    headers: { ...headers, origin: "https://polaris.example.invalid" },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  return createORPCClient(link) as unknown as {
    device: {
      list: () => Promise<{
        devices: {
          createdAt: string;
          lastSeenAt: string;
          revokedAt: string | null;
        }[];
      }>;
      revokeCurrent: (input: unknown) => Promise<unknown>;
    };
    offline: {
      issueLease: (input: unknown) => Promise<unknown>;
    };
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("device.list read model", () => {
  it("says when each device was created, last seen and revoked, each from its own field", async () => {
    const client = createClient({
      listDevices: () =>
        Promise.resolve([
          {
            createdAt: new Date("2026-10-01T08:00:00.000Z"),
            id: deviceId,
            label: "Balcão",
            lastSeenAt: new Date("2026-10-14T12:30:00.000Z"),
            revokedAt: new Date("2026-10-15T09:45:00.000Z"),
            userId: session.user.id,
          },
        ]),
      withAuthenticatedRequestContext: (input: {
        operation: (database: unknown, current: typeof session) => unknown;
      }) => Promise.resolve(input.operation({}, session)),
    });

    const { devices } = await client.device.list();

    expect(devices).toEqual([
      expect.objectContaining({
        createdAt: "2026-10-01T08:00:00.000Z",
        lastSeenAt: "2026-10-14T12:30:00.000Z",
        revokedAt: "2026-10-15T09:45:00.000Z",
      }),
    ]);
  });
});

describe("device.revokeCurrent request id", () => {
  it("gives the revocation and the logout record one new UUID when the header's is not an audit ID", async () => {
    // the middleware keeps this header for its shape; the audit refuses its version and variant
    const headerRequestId = "00000000-0000-0000-0000-000000000000";
    const revokeOwnDevice = vi.fn(
      (..._call: [unknown, string, string, { requestId: string }]) =>
        Promise.resolve({
          alreadyRevoked: false,
          endedCurrentSession: true,
          revokedGrantCount: 0,
        })
    );
    const recordAccess = vi.fn((_entry: { requestId: string }) =>
      Promise.resolve(true)
    );
    let keptRequestId: string | null = null;
    const client = createClient(
      {
        accessLogWriter: () => recordAccess,
        revokeOwnDevice,
        withAuthenticatedRequestContext: (input: {
          operation: (database: unknown, current: typeof session) => unknown;
        }) => Promise.resolve(input.operation({}, session)),
      },
      { "x-request-id": headerRequestId },
      (response) => {
        keptRequestId = response.headers.get("x-request-id");
      }
    );

    await client.device.revokeCurrent({ deviceId });

    expect(keptRequestId).toBe(headerRequestId);
    const revocationId = revokeOwnDevice.mock.calls[0]?.[3].requestId;
    expect(isUuid(revocationId)).toBe(true);
    expect(recordAccess).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ requestId: revocationId })
    );
  });
});

describe("offline.issueLease refusals outside the closed list", () => {
  it('logs the reason as "other" for a 409 the list does not name', async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const client = createClient({
      issueOfflineLeaseGrant: () => Promise.reject(new DeviceLimitError()),
      withTenantRequestContext: (input: {
        operation: (
          transaction: unknown,
          authorized: typeof identity
        ) => unknown;
      }) => Promise.resolve(input.operation({}, identity)),
    });

    await expect(
      client.offline.issueLease({ deviceId, organizationId })
    ).rejects.toMatchObject({ code: "CONFLICT" });

    expect(warn).toHaveBeenCalledExactlyOnceWith("offline_lease_refused", {
      reason: "other",
    });
  });
});
