import type {
  createDatabase as createHyperdriveDatabase,
  DatabaseOptions,
} from "@polaris/db/client";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AuthenticatedRequestContextDependencies,
  createAuthenticatedRequestContext,
} from "./authenticated-request-context";
import type { ServerEnv, WorkerBindings } from "./environment";
import { requestIdMiddleware } from "./middleware/request-id";

const NOW = new Date("2026-11-19T02:50:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

const baseBindings = {
  AUTH_HYPERDRIVE: { connectionString: "postgresql://auth.invalid/neondb" },
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
} satisfies WorkerBindings;

function contextWithDatabaseSpy(
  session: unknown = {
    session: { createdAt: new Date(NOW), id: "session-1" },
    user: { id: "test-user" },
  }
) {
  const db = {} as ReturnType<typeof createHyperdriveDatabase>["db"];
  const endPool = vi.fn(async () => undefined);
  const standIn = (_connectionString: string, _options?: DatabaseOptions) => ({
    db,
    pool: { end: endPool } as unknown as ReturnType<
      typeof createHyperdriveDatabase
    >["pool"],
  });
  const createDatabase = vi.fn(standIn);
  const createAuthDatabase = vi.fn(standIn);
  const createAuth = vi.fn(() => ({
    api: {
      getSession: vi.fn(async () => session),
    },
  }));
  const run = createAuthenticatedRequestContext({
    createAuth:
      createAuth as unknown as AuthenticatedRequestContextDependencies["createAuth"],
    createAuthDatabase:
      createAuthDatabase as unknown as AuthenticatedRequestContextDependencies["createAuthDatabase"],
    createDatabase:
      createDatabase as unknown as AuthenticatedRequestContextDependencies["createDatabase"],
  });

  return { createAuthDatabase, createDatabase, endPool, run };
}

describe("Better Auth once per isolate", () => {
  function isolateWithTwoPools() {
    const databases: { db: object; pool: { end: () => Promise<void> } }[] = [];
    const createDatabase = vi.fn(() => {
      const created = {
        db: { id: databases.length },
        pool: { end: vi.fn(() => Promise.resolve()) },
      };
      databases.push(created);
      return created;
    });
    const seen: { database: unknown; id: unknown; requestId: string }[] = [];
    const createAuth = vi.fn(
      (
        options: Parameters<
          AuthenticatedRequestContextDependencies["createAuth"]
        >[0]
      ) => ({
        api: {
          getSession: vi.fn(() => {
            seen.push({
              database: options.database,
              id: (options.database as unknown as { id: unknown }).id,
              requestId: options.requestId(),
            });
            return Promise.resolve({
              session: { createdAt: new Date(NOW), id: "session-1" },
              user: { id: "test-user" },
            });
          }),
        },
      })
    );
    const run = createAuthenticatedRequestContext({
      createAuth:
        createAuth as unknown as AuthenticatedRequestContextDependencies["createAuth"],
      createAuthDatabase:
        createDatabase as unknown as AuthenticatedRequestContextDependencies["createAuthDatabase"],
      createDatabase:
        createDatabase as unknown as AuthenticatedRequestContextDependencies["createDatabase"],
    });
    const request = (bindings: WorkerBindings = baseBindings) =>
      run({
        bindings,
        operation: async (database) => database,
        request: new Request("https://polaris.example.invalid/rpc"),
      });
    return { createAuth, databases, request, seen };
  }

  it("builds the instance once for many requests", async () => {
    const { createAuth, request } = isolateWithTwoPools();

    await request();
    await request();
    await request();

    expect(createAuth).toHaveBeenCalledTimes(1);
  });

  it("gives each request its own pool and database, and keeps none of them afterwards", async () => {
    const { databases, request, seen } = isolateWithTwoPools();

    const first = await request();
    const second = await request();

    // two pools per request (authentication and tenant), none shared between requests
    expect(databases).toHaveLength(4);
    expect(new Set(databases.map(({ pool }) => pool)).size).toBe(4);
    expect(new Set(databases.map(({ db }) => db)).size).toBe(4);
    expect(first).not.toBe(second);
    // the instance read the authentication database of each request, not the first one
    expect(seen.map(({ id }) => id)).toEqual([0, 2]);
    expect(new Set(seen.map(({ requestId }) => requestId)).size).toBe(2);
    // what the instance holds is a forwarder with no database of its own outside a request
    expect(seen[0]?.database).toBe(seen[1]?.database);
    expect(
      () => (seen[0]?.database as { id: unknown } | undefined)?.id
    ).toThrow("request_database_unavailable");
  });

  it("reads the session with the identifier of the request, so its record of access points at it", async () => {
    const { request, seen } = isolateWithTwoPools();
    const app = new Hono<ServerEnv>();
    app.use("*", requestIdMiddleware);
    app.post("/rpc", async (context) => {
      await request();
      return context.body(null, 204);
    });

    const response = await app.request("/rpc", { method: "POST" });

    expect(seen[0]?.requestId).toBe(response.headers.get("X-Request-Id"));
  });

  it("runs the real Better Auth through the forwarder: no cookie is a missing session, with no connection opened", async () => {
    const run = createAuthenticatedRequestContext();
    const attempt = () =>
      run({
        bindings: baseBindings,
        operation: async () => "unreachable",
        request: new Request("https://polaris.example.invalid/rpc"),
      });

    await expect(attempt()).rejects.toMatchObject({ code: "session_required" });
    await expect(attempt()).rejects.toMatchObject({ code: "session_required" });
  });

  it("builds another instance when the configuration changes", async () => {
    const { createAuth, request } = isolateWithTwoPools();

    await request();
    await request({ ...baseBindings, BETTER_AUTH_SECRET: "b".repeat(32) });

    expect(createAuth).toHaveBeenCalledTimes(2);
  });
});

describe("when the isolate drops the Better Auth instance", () => {
  const session = {
    session: { createdAt: new Date(NOW), id: "session-1" },
    user: { id: "test-user" },
  };

  /** `startFails` makes the instance's `$context` reject, as Better Auth's does when its assembling fails. */
  function isolate(getSession: () => Promise<unknown>, startFails = false) {
    const createAuth = vi.fn(() => ({
      $context: startFails
        ? Promise.reject(new Error("the start failed"))
        : Promise.resolve({}),
      api: { getSession: vi.fn(getSession) },
    }));
    const run = createAuthenticatedRequestContext({
      createAuth:
        createAuth as unknown as AuthenticatedRequestContextDependencies["createAuth"],
      createAuthDatabase: (() => ({
        db: {},
        pool: { end: () => Promise.resolve() },
      })) as unknown as AuthenticatedRequestContextDependencies["createAuthDatabase"],
      createDatabase: (() => ({
        db: {},
        pool: { end: () => Promise.resolve() },
      })) as unknown as AuthenticatedRequestContextDependencies["createDatabase"],
    });
    const request = () =>
      run({
        bindings: baseBindings,
        operation: async () => "ok",
        request: new Request("https://polaris.example.invalid/rpc"),
      });
    return { createAuth, request };
  }

  it("keeps it when a request fails on the database: the next one does not assemble it again", async () => {
    const outage: { down: boolean } = { down: true };
    const { createAuth, request } = isolate(() =>
      outage.down
        ? Promise.reject(new Error("the database is down"))
        : Promise.resolve(session)
    );

    await expect(request()).rejects.toThrow("the database is down");
    await expect(request()).rejects.toThrow("the database is down");
    outage.down = false;
    await expect(request()).resolves.toBe("ok");

    expect(createAuth).toHaveBeenCalledTimes(1);
  });

  it("keeps it when the session lookup is refused", async () => {
    const { createAuth, request } = isolate(() =>
      Promise.reject(new Error("invalid session token"))
    );

    await expect(request()).rejects.toThrow("invalid session token");
    await expect(request()).rejects.toThrow("invalid session token");

    expect(createAuth).toHaveBeenCalledTimes(1);
  });

  it("assembles it again on the next request when its start (`$context`) rejected", async () => {
    const { createAuth, request } = isolate(
      () => Promise.reject(new Error("the start failed")),
      true
    );

    await expect(request()).rejects.toThrow("the start failed");
    await expect(request()).rejects.toThrow("the start failed");

    expect(createAuth).toHaveBeenCalledTimes(2);
  });
});

describe("authenticated request database connection", () => {
  it("allows a longer local Hyperdrive-emulation timeout when configured", async () => {
    const {
      createAuthDatabase: createAuthDatabaseSpy,
      createDatabase: createDatabaseSpy,
      endPool,
      run,
    } = contextWithDatabaseSpy();
    const bindings = {
      ...baseBindings,
      AUTH_DATABASE_CONNECT_TIMEOUT_MS: "30000",
    };

    await expect(
      run({
        bindings,
        operation: async () => "ok",
        request: new Request("https://polaris.example.invalid/rpc"),
      })
    ).resolves.toBe("ok");

    expect(createDatabaseSpy).toHaveBeenCalledWith(
      baseBindings.HYPERDRIVE.connectionString,
      { connectionTimeoutMillis: 30_000, maxConnections: 1 }
    );
    expect(createAuthDatabaseSpy).toHaveBeenCalledExactlyOnceWith(
      baseBindings.AUTH_HYPERDRIVE.connectionString,
      { connectionTimeoutMillis: 30_000, maxConnections: 1 }
    );
    expect(createDatabaseSpy).toHaveBeenCalledOnce();
    expect(endPool).toHaveBeenCalledTimes(2);
  });

  it("leaves the database helper default unchanged when unset", async () => {
    const { createDatabase: createDatabaseSpy, run } = contextWithDatabaseSpy();

    await run({
      bindings: baseBindings,
      operation: async () => "ok",
      request: new Request("https://polaris.example.invalid/rpc"),
    });

    expect(createDatabaseSpy).toHaveBeenCalledWith(
      baseBindings.HYPERDRIVE.connectionString,
      { maxConnections: 1 }
    );
  });

  it("rejects a session without an id, running no operation", async () => {
    const { run } = contextWithDatabaseSpy({
      session: { createdAt: new Date(NOW) },
      user: { id: "test-user" },
    });
    const operation = vi.fn(async () => "ok");

    await expect(
      run({
        bindings: baseBindings,
        operation,
        request: new Request("https://polaris.example.invalid/rpc"),
      })
    ).rejects.toMatchObject({ code: "session_required" });
    expect(operation).not.toHaveBeenCalled();
  });
});

describe("the check of the legal acceptance at the gate", () => {
  function contextWithAcceptance() {
    const readAccepted = vi.fn(async () => ({}));
    const createDatabase = vi.fn(() => ({
      db: {},
      pool: { end: vi.fn(async () => undefined) },
    }));
    const run = createAuthenticatedRequestContext({
      createAuth: (() => ({
        api: {
          getSession: vi.fn(async () => ({
            session: { createdAt: new Date(NOW), id: "session-1" },
            user: { id: "test-user" },
          })),
        },
      })) as unknown as AuthenticatedRequestContextDependencies["createAuth"],
      createAuthDatabase:
        createDatabase as unknown as AuthenticatedRequestContextDependencies["createAuthDatabase"],
      createDatabase:
        createDatabase as unknown as AuthenticatedRequestContextDependencies["createDatabase"],
      readAcceptedLegalVersions: readAccepted,
    });
    return { readAccepted, run };
  }
  const enforced = { ...baseBindings, LEGAL_ACCEPTANCE_ENFORCED: "true" };

  it("runs for every caller that does not opt out of it, and refuses before the operation", async () => {
    const { readAccepted, run } = contextWithAcceptance();
    const operation = vi.fn(async () => "ran");
    await expect(
      run({
        bindings: enforced,
        operation,
        request: new Request("https://polaris.example.invalid/rpc"),
      })
    ).rejects.toMatchObject({ code: "legal_acceptance_required" });
    expect(readAccepted).toHaveBeenCalledOnce();
    expect(operation).not.toHaveBeenCalled();
  });

  it("is skipped only when the caller says the entry of its tenant transaction checks it", async () => {
    const { readAccepted, run } = contextWithAcceptance();
    await expect(
      run({
        bindings: enforced,
        legalAcceptanceCheckedAtTenantEntry: true,
        operation: async () => "ran",
        request: new Request("https://polaris.example.invalid/rpc"),
      })
    ).resolves.toBe("ran");
    expect(readAccepted).not.toHaveBeenCalled();
  });
});

describe("the 30-day absolute lifetime of the session at the gate", () => {
  const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
  const request = () => new Request("https://polaris.example.invalid/rpc");
  const sessionCreatedAt = (createdAt: Date | string) => ({
    session: { createdAt, id: "session-1" },
    user: { id: "test-user" },
  });

  it("refuses a session created exactly 30 days ago, running no operation and ending the authentication pool", async () => {
    const { createDatabase, endPool, run } = contextWithDatabaseSpy(
      sessionCreatedAt(new Date(NOW.getTime() - THIRTY_DAYS_MS))
    );
    const operation = vi.fn(async () => "ok");

    await expect(
      run({ bindings: baseBindings, operation, request: request() })
    ).rejects.toMatchObject({ code: "session_required" });
    expect(operation).not.toHaveBeenCalled();
    // refused before the tenant pool is opened: only the authentication pool exists, and it ends
    expect(createDatabase).not.toHaveBeenCalled();
    expect(endPool).toHaveBeenCalledTimes(1);
  });

  it("accepts a session created 30 days minus 1 ms ago", async () => {
    const { endPool, run } = contextWithDatabaseSpy(
      sessionCreatedAt(new Date(NOW.getTime() - THIRTY_DAYS_MS + 1))
    );
    const operation = vi.fn(async () => "ok");

    await expect(
      run({ bindings: baseBindings, operation, request: request() })
    ).resolves.toBe("ok");
    expect(operation).toHaveBeenCalledOnce();
    expect(endPool).toHaveBeenCalledTimes(2);
  });

  it("refuses a session whose creation time is unreadable, running no operation and ending the authentication pool", async () => {
    const { createDatabase, endPool, run } = contextWithDatabaseSpy(
      sessionCreatedAt("not-a-date")
    );
    const operation = vi.fn(async () => "ok");

    await expect(
      run({ bindings: baseBindings, operation, request: request() })
    ).rejects.toMatchObject({ code: "session_required" });
    expect(operation).not.toHaveBeenCalled();
    // refused before the tenant pool is opened: only the authentication pool exists, and it ends
    expect(createDatabase).not.toHaveBeenCalled();
    expect(endPool).toHaveBeenCalledTimes(1);
  });
});
