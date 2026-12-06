import { LEGAL_DOCUMENTS } from "@polaris/domain/legal/legal-documents";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AuthenticatedRequestContextDependencies,
  createAuthenticatedRequestContext,
} from "./authenticated-request-context";
import type { WorkerBindings } from "./environment";

/**
 * The edges of the gate of every authenticated request that its sibling test leaves loose: the secret and the base
 * URL it needs, the timeout of the database that is read from the configuration, a session whose ids are blank, and
 * the legal acceptance that is complete. The databases are stand-ins that record what they were asked, and the
 * session is written by hand. The clock is fixed at NOW so the 30-day lifetime of the session is measured from a
 * known instant.
 */
const NOW = new Date("2026-11-19T02:50:00.000Z");
const REQUEST_URL = "https://polaris.example.invalid/rpc";

const baseBindings = {
  AUTH_HYPERDRIVE: { connectionString: "postgresql://auth.invalid/neondb" },
  BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
  BETTER_AUTH_SECRET: "a".repeat(32),
  HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
} satisfies WorkerBindings;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

const goodSession = {
  session: { createdAt: NOW, id: "session-1" },
  user: { id: "test-user" },
};

function gate(session: unknown = goodSession, accepted: object = {}) {
  const stand = () => ({
    db: {},
    pool: { end: vi.fn(() => Promise.resolve()) },
  });
  const createDatabase = vi.fn(stand);
  const createAuthDatabase = vi.fn(stand);
  const run = createAuthenticatedRequestContext({
    createAuth: (() => ({
      api: { getSession: () => Promise.resolve(session) },
    })) as unknown as AuthenticatedRequestContextDependencies["createAuth"],
    createAuthDatabase:
      createAuthDatabase as unknown as AuthenticatedRequestContextDependencies["createAuthDatabase"],
    createDatabase:
      createDatabase as unknown as AuthenticatedRequestContextDependencies["createDatabase"],
    readAcceptedLegalVersions: (() =>
      Promise.resolve(accepted)) as unknown as NonNullable<
      AuthenticatedRequestContextDependencies["readAcceptedLegalVersions"]
    >,
  });
  const operation = vi.fn(() => Promise.resolve("ran"));
  const call = (bindings: object) =>
    run({
      bindings: bindings as WorkerBindings,
      operation,
      request: new Request(REQUEST_URL),
    });
  return { call, createAuthDatabase, createDatabase, operation };
}

describe("what the gate needs before it opens a connection", () => {
  it.each([
    ["no secret", { BETTER_AUTH_SECRET: undefined }],
    ["a secret of 31 characters", { BETTER_AUTH_SECRET: "a".repeat(31) }],
    ["no base URL", { BETTER_AUTH_BASE_URL: undefined }],
  ])(
    "refuses with %s, opening nothing and running nothing",
    async (_name, missing) => {
      const { call, createAuthDatabase, createDatabase, operation } = gate();
      await expect(call({ ...baseBindings, ...missing })).rejects.toMatchObject(
        {
          code: "authentication_unavailable",
        }
      );
      expect(createAuthDatabase).not.toHaveBeenCalled();
      expect(createDatabase).not.toHaveBeenCalled();
      expect(operation).not.toHaveBeenCalled();
    }
  );
});

describe("the timeout of the database read from the configuration", () => {
  it.each([
    ["with spaces around it", " 5000 ", 5000],
    ["at the lowest value", "1000", 1000],
    ["at the highest value", "30000", 30_000],
  ])("is used %s", async (_name, configured, expected) => {
    const { call, createAuthDatabase, operation } = gate();
    await expect(
      call({ ...baseBindings, AUTH_DATABASE_CONNECT_TIMEOUT_MS: configured })
    ).resolves.toBe("ran");
    expect(createAuthDatabase).toHaveBeenCalledWith(
      baseBindings.AUTH_HYPERDRIVE.connectionString,
      { connectionTimeoutMillis: expected, maxConnections: 1 }
    );
    expect(operation).toHaveBeenCalledOnce();
  });

  it.each([
    ["just under the lowest value", "999"],
    ["just over the highest value", "30001"],
    ["with an exponent", "1e3"],
  ])("refuses a value %s, opening nothing", async (_name, configured) => {
    const { call, createAuthDatabase, operation } = gate();
    await expect(
      call({ ...baseBindings, AUTH_DATABASE_CONNECT_TIMEOUT_MS: configured })
    ).rejects.toMatchObject({ code: "authentication_unavailable" });
    expect(createAuthDatabase).not.toHaveBeenCalled();
    expect(operation).not.toHaveBeenCalled();
  });
});

describe("a session that does not say who it is", () => {
  it.each([
    ["a blank user id", { ...goodSession, user: { id: "   " } }],
    [
      "a blank session id",
      { ...goodSession, session: { ...goodSession.session, id: "  " } },
    ],
    ["no session", null],
  ])("is refused with %s, running nothing", async (_name, session) => {
    const { call, operation } = gate(session);
    await expect(call(baseBindings)).rejects.toMatchObject({
      code: "session_required",
    });
    expect(operation).not.toHaveBeenCalled();
  });
});

describe("the legal acceptance when it is enforced", () => {
  const enforced = { ...baseBindings, LEGAL_ACCEPTANCE_ENFORCED: "true" };

  it("lets the request through when every document in force was accepted", async () => {
    const accepted = {
      privacy: LEGAL_DOCUMENTS.privacy.minAcceptedVersion,
      terms: LEGAL_DOCUMENTS.terms.minAcceptedVersion,
    };
    const { call, operation } = gate(goodSession, accepted);
    await expect(call(enforced)).resolves.toBe("ran");
    expect(operation).toHaveBeenCalledOnce();
  });

  it("refuses when one of the two was not accepted", async () => {
    const { call, operation } = gate(goodSession, {
      terms: LEGAL_DOCUMENTS.terms.minAcceptedVersion,
    });
    await expect(call(enforced)).rejects.toMatchObject({
      code: "legal_acceptance_required",
    });
    expect(operation).not.toHaveBeenCalled();
  });
});
