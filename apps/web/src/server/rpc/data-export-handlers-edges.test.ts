import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import type { TenantRequestContextInput } from "../tenant-request-context";
import { createRpcRouter } from "./router";

const organizationId = "org_7b9c212a";
const userId = "session-user-17";
const requestIdPattern = /^[0-9a-f-]{36}$/i;
const failedAt = new Date("2026-10-17T12:00:00.000Z");
const NOW = new Date("2026-11-19T02:50:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

const testBindings = {
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
  ONBOARDING_HYPERDRIVE: {
    connectionString: "postgresql://onboarding.invalid/neondb",
  },
} satisfies WorkerBindings;

type Overrides = NonNullable<Parameters<typeof createRpcRouter>[0]>;

function createClient(overrides: Record<string, unknown>) {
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
    dataExport: {
      list: (input: unknown) => Promise<{ exports: unknown[] }>;
      listClosed: (input: unknown) => Promise<{ exports: unknown[] }>;
      request: (input: unknown) => Promise<unknown>;
      requestClosed: (input: unknown) => Promise<unknown>;
    };
  };
}

function tenant() {
  return (input: TenantRequestContextInput<unknown>) =>
    input.operation({} as never, {
      capability: input.capability,
      organizationId: input.requestedOrganizationId,
      role: "owner",
      userId,
    });
}

function authenticated() {
  return async (input: {
    operation: (
      database: unknown,
      current: { session: { createdAt: Date }; user: { id: string } }
    ) => Promise<unknown>;
  }) =>
    input.operation(
      {},
      { session: { createdAt: new Date(NOW) }, user: { id: userId } }
    );
}

const failedExport = {
  errorCode: "build_failed",
  expiresAt: null,
  files: [],
  formats: ["json"],
  id: "0199c2d0-0000-7000-8000-0000000000aa",
  readyAt: null,
  requestedAt: failedAt,
  status: "failed",
  totalBytes: null,
};

const failedAnswer = {
  errorCode: "build_failed",
  expiresAt: null,
  files: [],
  formats: ["json"],
  id: "0199c2d0-0000-7000-8000-0000000000aa",
  readyAt: null,
  requestedAt: failedAt.toISOString(),
  status: "failed",
  totalBytes: null,
};

describe("dataExport: what the handlers pass on and what they answer", () => {
  it("list shows why a copy failed and keeps the dates it never got as null", async () => {
    const result = await createClient({
      dataExportRepository: {
        listDataExports: () => Promise.resolve([failedExport]),
      },
      withTenantRequestContext: tenant(),
    }).dataExport.list({ organizationId });
    expect(result.exports).toEqual([failedAnswer]);
  });

  it("listClosed shows why a copy failed", async () => {
    const result = await createClient({
      dataExportRepository: {
        listClosedDataExports: () =>
          Promise.resolve([{ ...failedExport, mode: "closed" }]),
      },
      withAuthenticatedRequestContext: authenticated(),
    }).dataExport.listClosed({ organizationId });
    expect(result.exports).toEqual([{ ...failedAnswer, mode: "closed" }]);
  });

  it("request records the ID of the request in the audit trail", async () => {
    const requestDataExport = vi.fn(() =>
      Promise.resolve({ id: "0199c2d0-0000-7000-8000-0000000000aa" })
    );
    await createClient({
      dataExportRepository: { requestDataExport },
      withTenantRequestContext: tenant(),
    }).dataExport.request({ formats: ["json"], organizationId });
    expect(requestDataExport).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { formats: ["json"], requestId: expect.stringMatching(requestIdPattern) }
    );
  });

  it("requestClosed records the ID of the request in the audit trail", async () => {
    const requestClosedDataExport = vi.fn(
      async (_database: unknown, _userId: string, _input: unknown) => ({
        id: "0199c2d0-0000-7000-8000-0000000000bb",
      })
    );
    await createClient({
      dataExportRepository: { requestClosedDataExport },
      withAuthenticatedRequestContext: authenticated(),
    }).dataExport.requestClosed({ formats: ["csv"], organizationId });
    expect(requestClosedDataExport).toHaveBeenCalledWith(
      expect.anything(),
      userId,
      {
        formats: ["csv"],
        organizationId,
        requestId: expect.stringMatching(requestIdPattern),
      }
    );
  });
});
