import {
  EntitlementDeniedError,
  EntitlementLimitReachedError,
} from "@polaris/domain/billing/entitlements";
import { EntitlementVariantLockedError } from "@polaris/domain/billing/operational-selection";
import {
  OFFLINE_LEASE_CLOCK_SKEW_MS,
  type OfflineLeaseClaims,
} from "@polaris/domain/offline/offline-lease";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OfflineLeaseRejectedError } from "./offline-lease-repository";
import {
  type RunSyncCommandInput,
  runSyncCommand,
  type SyncJson,
} from "./sync-command-repository";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "./tenant-transaction";

const mocks = vi.hoisted(() => ({
  isFlagEnabled: vi.fn(),
  validateOfflineLeaseClaims: vi.fn(),
}));

vi.mock("./entitlement-enforcement", () => ({
  isFlagEnabled: mocks.isFlagEnabled,
}));
vi.mock("./offline-lease-repository", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./offline-lease-repository")>()),
  validateOfflineLeaseClaims: mocks.validateOfflineLeaseClaims,
}));

const NOW = new Date("2026-10-18T12:00:00.000Z");
const HASH = "a".repeat(64);
const HOUR_MS = 3_600_000;
const ISSUED_MS = NOW.getTime() - 48 * HOUR_MS;
const EXPIRES_MS = NOW.getTime() - 24 * HOUR_MS;

const identity = {
  organizationId: "organization-1",
  userId: "user-a",
} as TenantRequestIdentity;

/** A lease that was issued two days ago and expired yesterday. */
const claims = {
  dev: "device-1",
  exp: EXPIRES_MS / 1000,
  iat: ISSUED_MS / 1000,
  jti: "grant-1",
  sub: "user-a",
} as OfflineLeaseClaims;

function input(
  overrides: Partial<RunSyncCommandInput> = {}
): RunSyncCommandInput {
  return {
    commandId: "command-1",
    commandType: "customer.create",
    createdAt: new Date(ISSUED_MS + HOUR_MS),
    deviceId: "device-1",
    leaseClaims: claims,
    now: NOW,
    payloadHash: HASH,
    ...overrides,
  };
}

const stored = {
  commandType: "customer.create",
  outcomeCode: null,
  outcomeResult: { id: "customer-1" },
  outcomeStatus: "accepted",
  payloadHash: HASH,
  userId: "user-a",
};

const dialect = new PgDialect();

function fakeTransaction(existing: unknown[] = []) {
  const calls: string[] = [];
  const queries: { params: unknown[]; sql: string }[] = [];
  const lookups: unknown[][] = [];
  const inserted: unknown[] = [];
  const savepoint = {} as TenantRequestTransaction;
  const chain = {
    from: () => chain,
    limit: () => Promise.resolve(existing),
    where: (condition: SQL) => {
      lookups.push(dialect.sqlToQuery(condition).params);
      return chain;
    },
  };
  const transaction = {
    execute: (query: SQL) => {
      calls.push("lock");
      queries.push(dialect.sqlToQuery(query));
      return Promise.resolve({ rows: [] });
    },
    insert: () => ({
      values: (value: unknown) => {
        inserted.push(value);
        return Promise.resolve();
      },
    }),
    select: () => {
      calls.push("read");
      return chain;
    },
    transaction: (run: (nested: TenantRequestTransaction) => unknown) =>
      run(savepoint),
  } as unknown as TenantRequestTransaction;
  return { calls, inserted, lookups, queries, savepoint, transaction };
}

const accept = (_savepoint: TenantRequestTransaction) =>
  Promise.resolve<SyncJson>({ id: "sale-1" });
const refuse = (error: unknown) => () => Promise.reject(error);
const domainCode = () => "domain_refusal";
const unclassified = () => null;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.isFlagEnabled.mockImplementation(() => Promise.resolve(true));
});

describe("runSyncCommand reading the record of a command", () => {
  it("takes the command's lock before reading the record of that organization and command", async () => {
    const fake = fakeTransaction();

    await runSyncCommand(
      fake.transaction,
      identity,
      input(),
      accept,
      unclassified
    );

    expect(fake.calls).toEqual(["lock", "read"]);
    expect(fake.queries[0]?.sql).toContain("pg_advisory_xact_lock");
    expect(fake.queries[0]?.params).toEqual([
      "sync-command:organization-1:command-1",
    ]);
    expect(fake.lookups).toEqual([["organization-1", "command-1"]]);
  });

  it.each([
    ["another type", { commandType: "sale.confirm" }],
    ["another content", { payloadHash: "b".repeat(64) }],
  ])("refuses a known command ID sent with %s", async (_label, change) => {
    const fake = fakeTransaction([stored]);
    const execute = vi.fn();

    const outcome = await runSyncCommand(
      fake.transaction,
      identity,
      input(change),
      execute,
      unclassified
    );

    expect(outcome).toEqual({
      code: "command_id_reused",
      replayed: false,
      result: null,
      status: "rejected",
    });
    expect(execute).not.toHaveBeenCalled();
    expect(fake.inserted).toEqual([]);
  });

  it("replays a record hashed under an older key as the same content", async () => {
    const fake = fakeTransaction([{ ...stored, payloadHash: "c".repeat(64) }]);

    const outcome = await runSyncCommand(
      fake.transaction,
      identity,
      input({ equivalentPayloadHashes: ["c".repeat(64)] }),
      accept,
      unclassified
    );

    expect(outcome).toEqual({
      code: null,
      replayed: true,
      result: { id: "customer-1" },
      status: "accepted",
    });
  });
});

describe("runSyncCommand running a new command", () => {
  it("runs it in a savepoint and records it as accepted under its lease", async () => {
    const fake = fakeTransaction();
    const execute = vi.fn(accept);

    const outcome = await runSyncCommand(
      fake.transaction,
      identity,
      input(),
      execute,
      unclassified
    );

    expect(execute).toHaveBeenCalledExactlyOnceWith(fake.savepoint);
    expect(execute.mock.calls[0]?.[0]).toBe(fake.savepoint);
    expect(outcome).toEqual({
      code: null,
      replayed: false,
      result: { id: "sale-1" },
      status: "accepted",
    });
    expect(fake.inserted).toEqual([
      {
        commandId: "command-1",
        commandType: "customer.create",
        deviceId: "device-1",
        leaseGrantId: "grant-1",
        organizationId: "organization-1",
        outcomeCode: null,
        outcomeResult: { id: "sale-1" },
        outcomeStatus: "accepted",
        payloadHash: HASH,
        userId: "user-a",
      },
    ]);
  });

  it("records the refusal of the domain with its code", async () => {
    const fake = fakeTransaction();

    const outcome = await runSyncCommand(
      fake.transaction,
      identity,
      input(),
      refuse(new Error("out_of_stock")),
      domainCode
    );

    expect(outcome).toMatchObject({
      code: "domain_refusal",
      status: "rejected",
    });
    expect(fake.inserted).toMatchObject([
      { outcomeCode: "domain_refusal", outcomeStatus: "rejected" },
    ]);
  });

  it("lets an error nobody classifies fail, recording nothing", async () => {
    const fake = fakeTransaction();

    await expect(
      runSyncCommand(
        fake.transaction,
        identity,
        input(),
        refuse(new Error("connection_lost")),
        unclassified
      )
    ).rejects.toThrow("connection_lost");
    expect(fake.inserted).toEqual([]);
  });

  it.each([
    [
      "a limit reached",
      new EntitlementLimitReachedError("goals.active.max", 1),
    ],
    ["a denied flag", new EntitlementDeniedError("offline.write")],
    ["a locked variant", new EntitlementVariantLockedError("variant-1")],
  ])(
    "keeps %s of the plan unrecorded, so the command can be sent again",
    async (_label, error) => {
      const fake = fakeTransaction();

      const outcome = await runSyncCommand(
        fake.transaction,
        identity,
        input(),
        refuse(error),
        domainCode
      );

      expect(outcome).toMatchObject({
        code: "entitlement_changed",
        status: "rejected",
      });
      expect(fake.inserted).toEqual([]);
    }
  );

  it("does not run a command of a plan without offline writes", async () => {
    mocks.isFlagEnabled.mockImplementation((_transaction, _scope, key) =>
      Promise.resolve(key !== "offline.write")
    );
    const fake = fakeTransaction();
    const execute = vi.fn(accept);

    const outcome = await runSyncCommand(
      fake.transaction,
      identity,
      input(),
      execute,
      unclassified
    );

    expect(outcome).toMatchObject({
      code: "entitlement_changed",
      status: "rejected",
    });
    expect(execute).not.toHaveBeenCalled();
    expect(fake.inserted).toEqual([]);
  });
});

describe("runSyncCommand checking who sent a new command and when", () => {
  async function refusal(change: Partial<RunSyncCommandInput>) {
    const fake = fakeTransaction();
    const execute = vi.fn(accept);
    const outcome = await runSyncCommand(
      fake.transaction,
      identity,
      input(change),
      execute,
      unclassified
    );
    return { execute, inserted: fake.inserted, outcome };
  }

  it.each([
    ["a payload already refused", { precheckFailure: "bad" }, "bad"],
    ["another device", { deviceId: "device-2" }, "wrong_device"],
    [
      "a time before the lease",
      { createdAt: new Date(ISSUED_MS - OFFLINE_LEASE_CLOCK_SKEW_MS - 1) },
      "invalid_creation_time",
    ],
    [
      "a time after the lease",
      { createdAt: new Date(EXPIRES_MS + OFFLINE_LEASE_CLOCK_SKEW_MS + 1) },
      "invalid_creation_time",
    ],
    [
      "a time ahead of the server",
      {
        createdAt: new Date(NOW.getTime() + OFFLINE_LEASE_CLOCK_SKEW_MS + 1),
        leaseClaims: { ...claims, exp: (NOW.getTime() + HOUR_MS) / 1000 },
      },
      "invalid_creation_time",
    ],
  ])(
    "records the refusal of %s without running it",
    async (_label, change, code) => {
      const { execute, inserted, outcome } = await refusal(change);

      expect(outcome).toMatchObject({ code, status: "rejected" });
      expect(execute).not.toHaveBeenCalled();
      expect(inserted).toMatchObject([
        { outcomeCode: code, outcomeStatus: "rejected" },
      ]);
    }
  );

  it("revalidates the lease, accepting one that expired after the command", async () => {
    const fake = fakeTransaction();

    await runSyncCommand(
      fake.transaction,
      identity,
      input(),
      accept,
      unclassified
    );

    expect(mocks.validateOfflineLeaseClaims).toHaveBeenCalledExactlyOnceWith(
      fake.transaction,
      identity,
      claims,
      NOW,
      { allowExpired: true }
    );
  });

  it("records a lease the server no longer honours as revoked", async () => {
    mocks.validateOfflineLeaseClaims.mockRejectedValue(
      new OfflineLeaseRejectedError("grant_revoked")
    );

    const { execute, inserted, outcome } = await refusal({});

    expect(outcome).toMatchObject({ code: "authorization_revoked" });
    expect(execute).not.toHaveBeenCalled();
    expect(inserted).toMatchObject([
      { outcomeCode: "authorization_revoked", outcomeStatus: "rejected" },
    ]);
  });

  it("does not turn a failure while revalidating into a refusal", async () => {
    mocks.validateOfflineLeaseClaims.mockRejectedValue(
      new Error("connection_lost")
    );
    const fake = fakeTransaction();

    await expect(
      runSyncCommand(fake.transaction, identity, input(), accept, unclassified)
    ).rejects.toThrow("connection_lost");
    expect(fake.inserted).toEqual([]);
  });
});
