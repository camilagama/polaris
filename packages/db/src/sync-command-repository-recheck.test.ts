import type { OfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { beforeEach, describe, expect, it, vi } from "vitest";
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

const identity = {
  organizationId: "organization-1",
  userId: "user-a",
} as TenantRequestIdentity;

const claims = {
  dev: "device-1",
  exp: (NOW.getTime() + HOUR_MS) / 1000,
  iat: (NOW.getTime() - 2 * HOUR_MS) / 1000,
  jti: "grant-1",
  sub: "user-a",
} as OfflineLeaseClaims;

function input(isEntitled: () => Promise<boolean>): RunSyncCommandInput {
  return {
    commandId: "command-1",
    commandType: "customer.create",
    createdAt: new Date(NOW.getTime() - HOUR_MS),
    deviceId: "device-1",
    isEntitled,
    leaseClaims: claims,
    now: NOW,
    payloadHash: HASH,
  };
}

/** A transaction with no record of the command yet. */
function fakeTransaction() {
  const inserted: unknown[] = [];
  const chain = {
    from: () => chain,
    limit: () => Promise.resolve([]),
    where: () => chain,
  };
  const transaction = {
    execute: () => Promise.resolve({ rows: [] }),
    insert: () => ({
      values: (value: unknown) => {
        inserted.push(value);
        return Promise.resolve();
      },
    }),
    select: () => chain,
    transaction: (run: (nested: TenantRequestTransaction) => unknown) =>
      run({} as TenantRequestTransaction),
  } as unknown as TenantRequestTransaction;
  return { inserted, transaction };
}

async function send(isEntitled: () => Promise<boolean>) {
  const fake = fakeTransaction();
  const execute = vi.fn(() => Promise.resolve<SyncJson>({ id: "customer-1" }));
  const outcome = await runSyncCommand(
    fake.transaction,
    identity,
    input(isEntitled),
    execute,
    () => null
  );
  return { execute, inserted: fake.inserted, outcome };
}

const refusedByPlan = {
  code: "entitlement_changed",
  replayed: false,
  result: null,
  status: "rejected",
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.isFlagEnabled.mockResolvedValue(true);
});

describe("runSyncCommand with the caller's own recheck of the plan", () => {
  it("refuses, without running or recording, what the recheck denies", async () => {
    const isEntitled = vi.fn(() => Promise.resolve(false));

    const { execute, inserted, outcome } = await send(isEntitled);

    expect(isEntitled).toHaveBeenCalledOnce();
    expect(outcome).toEqual(refusedByPlan);
    expect(execute).not.toHaveBeenCalled();
    expect(inserted).toEqual([]);
  });

  it("runs and records as accepted what the recheck allows", async () => {
    const isEntitled = vi.fn(() => Promise.resolve(true));

    const { execute, inserted, outcome } = await send(isEntitled);

    expect(isEntitled).toHaveBeenCalledOnce();
    expect(outcome).toEqual({
      code: null,
      replayed: false,
      result: { id: "customer-1" },
      status: "accepted",
    });
    expect(execute).toHaveBeenCalledOnce();
    expect(inserted).toMatchObject([
      { commandId: "command-1", outcomeStatus: "accepted" },
    ]);
  });

  it("does not ask for the recheck when the plan has no offline writes", async () => {
    mocks.isFlagEnabled.mockImplementation((_transaction, _identity, key) =>
      Promise.resolve(key !== "offline.write")
    );
    const isEntitled = vi.fn(() => Promise.resolve(true));

    const { execute, inserted, outcome } = await send(isEntitled);

    expect(isEntitled).not.toHaveBeenCalled();
    expect(outcome).toEqual(refusedByPlan);
    expect(execute).not.toHaveBeenCalled();
    expect(inserted).toEqual([]);
  });
});
