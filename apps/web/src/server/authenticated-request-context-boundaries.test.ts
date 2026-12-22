import { LEGAL_DOCUMENTS } from "@polaris/domain/legal/legal-documents";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AuthenticatedRequestContextDependencies,
  createAuthenticatedRequestContext,
} from "./authenticated-request-context";
import type { WorkerBindings } from "./environment";
import { TenantRequestContextError } from "./request-context-error";

const NOW = new Date("2026-11-19T12:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

const session = {
  session: { createdAt: NOW, id: "session-1" },
  user: { id: "user-7" },
};

const bindings = {
  AUTH_HYPERDRIVE: { connectionString: "postgresql://auth.invalid/neondb" },
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://tenant.invalid/neondb" },
} satisfies WorkerBindings;

function harness() {
  const authDatabase = {
    db: { role: "auth" },
    pool: { end: vi.fn(() => Promise.resolve()) },
  };
  const tenantDatabase = {
    db: { role: "tenant" },
    pool: { end: vi.fn(() => Promise.resolve()) },
  };
  const createAuthDatabase = vi.fn(() => authDatabase);
  const createDatabase = vi.fn(() => tenantDatabase);
  const readAccepted = vi.fn(() =>
    Promise.resolve({
      privacy: LEGAL_DOCUMENTS.privacy.minAcceptedVersion,
      terms: LEGAL_DOCUMENTS.terms.minAcceptedVersion,
    })
  );
  const run = createAuthenticatedRequestContext({
    createAuth: (() => ({
      api: { getSession: () => Promise.resolve(session) },
    })) as unknown as AuthenticatedRequestContextDependencies["createAuth"],
    createAuthDatabase:
      createAuthDatabase as unknown as AuthenticatedRequestContextDependencies["createAuthDatabase"],
    createDatabase:
      createDatabase as unknown as AuthenticatedRequestContextDependencies["createDatabase"],
    readAcceptedLegalVersions: readAccepted as unknown as NonNullable<
      AuthenticatedRequestContextDependencies["readAcceptedLegalVersions"]
    >,
  });
  const operation = vi.fn((..._args: unknown[]) => Promise.resolve("ran"));
  const call = (override: object) =>
    run({
      bindings: { ...bindings, ...override } as WorkerBindings,
      operation: operation as never,
      request: new Request("https://polaris.example.invalid/rpc"),
    });
  return {
    authDatabase,
    call,
    createAuthDatabase,
    createDatabase,
    operation,
    readAccepted,
    tenantDatabase,
  };
}

describe("a deployed Worker without the authentication database", () => {
  it("answers authentication_unavailable and opens no connection", async () => {
    const { call, createAuthDatabase, createDatabase, operation } = harness();

    const refusal = await call({ AUTH_HYPERDRIVE: undefined }).catch(
      (error: unknown) => error
    );

    expect(refusal).toBeInstanceOf(TenantRequestContextError);
    expect(refusal).toMatchObject({ code: "authentication_unavailable" });
    expect(createAuthDatabase).not.toHaveBeenCalled();
    expect(createDatabase).not.toHaveBeenCalled();
    expect(operation).not.toHaveBeenCalled();
  });
});

describe("which database the operation receives", () => {
  it("is the tenant one when the tenant and authentication roles differ", async () => {
    const { authDatabase, call, operation, tenantDatabase } = harness();

    await call({});

    expect(operation.mock.calls[0]?.[0]).toBe(tenantDatabase.db);
    expect(operation.mock.calls[0]?.[0]).not.toBe(authDatabase.db);
  });

  it("is the authentication one when both resolve to the same connection", async () => {
    const { authDatabase, call, createDatabase, operation } = harness();

    await call({
      AUTH_HYPERDRIVE: {
        connectionString: bindings.HYPERDRIVE.connectionString,
      },
    });

    expect(createDatabase).not.toHaveBeenCalled();
    expect(operation.mock.calls[0]?.[0]).toBe(authDatabase.db);
  });
});

describe("the legal acceptance read at the gate", () => {
  it("reads the acceptance of the signed-in user on the authentication connection", async () => {
    const { authDatabase, call, readAccepted } = harness();

    await call({ LEGAL_ACCEPTANCE_ENFORCED: "true" });

    expect(readAccepted).toHaveBeenCalledExactlyOnceWith(
      authDatabase.pool,
      "user-7"
    );
  });
});
