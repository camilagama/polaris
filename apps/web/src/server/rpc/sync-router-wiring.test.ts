import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signOfflineLease } from "../../lib/offline-lease-token";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import type { SyncCommandHandler } from "../sync/push";
import { createRpcRouter } from "./router";

const NOW = new Date("2026-11-19T02:50:00.000Z");
const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const requestId = "0199c2d0-0000-7000-8000-0000000000aa";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const commandId = "0199c2d0-0000-7000-8000-000000000001";
const identity = {
  capability: "sync:push",
  organizationId,
  role: "owner",
  userId: "session-user-17",
};
const leaseSecret = "s".repeat(40);
const bindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  OFFLINE_LEASE_SECRET: leaseSecret,
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
  SYNC_PAYLOAD_HASH_SECRET: "h".repeat(32),
} satisfies WorkerBindings;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

type Overrides = NonNullable<Parameters<typeof createRpcRouter>[0]>;

async function push(overrides: Record<string, unknown>) {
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
    headers: {
      origin: "https://polaris.example.invalid",
      "x-request-id": requestId,
    },
    method: "POST",
    url: new URL("/rpc", "https://polaris.example.invalid"),
  });
  const issuedAt = new Date(NOW.getTime() - 3_600_000);
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["customer:update"],
      deviceId,
      epoch: 0,
      expiresAt: new Date(issuedAt.getTime() + 72 * 3_600_000),
      grantId: "0199c2d0-0000-7000-8000-000000000900",
      issuedAt,
      organizationId,
      userId: identity.userId,
    }),
    { id: "k1", secret: leaseSecret }
  );
  const client = createORPCClient(link) as unknown as {
    sync: { push: (input: unknown) => Promise<unknown> };
  };
  await client.sync.push({
    commands: [
      {
        baseVersion: null,
        commandId,
        createdAt: new Date(NOW.getTime() - 1_800_000).toISOString(),
        deviceId,
        lease,
        payload: { name: "Cliente" },
        type: "customer.create",
      },
    ],
    organizationId,
  });
}

describe("sync.push", () => {
  it("judges the lease by the server's clock and hands the request id to the command", async () => {
    const execute = vi.fn<SyncCommandHandler["execute"]>(() =>
      Promise.resolve({ created: true })
    );
    const customerHandler: SyncCommandHandler = {
      capability: "customer:update",
      classify: () => null,
      execute,
      parse: (payload) => payload,
      type: "customer.create",
    };
    const runSyncCommand = vi.fn(
      async (
        transaction: unknown,
        _identity: unknown,
        _command: unknown,
        run: (savepoint: unknown) => Promise<unknown>
      ) => ({
        code: null,
        replayed: false,
        result: await run(transaction),
        status: "accepted" as const,
      })
    );

    await push({ runSyncCommand, syncCommandHandlers: [customerHandler] });

    expect(runSyncCommand.mock.calls[0]?.[2]).toMatchObject({ now: NOW });
    expect(execute.mock.calls[0]?.[3]).toMatchObject({ requestId });
  });
});
