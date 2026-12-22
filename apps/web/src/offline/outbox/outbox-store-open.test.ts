import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signOfflineLease } from "../../lib/offline-lease-token";
import type { LocalNamespace } from "../namespace";
import type { OutboxCommandInput } from "./command";
import { MemoryOutboxStorage } from "./memory-storage";

const clearOutboxDatabase = vi.hoisted(() => vi.fn());
const openStorage = vi.hoisted(() => vi.fn());
const closeStorage = vi.hoisted(() => vi.fn());

vi.mock("./indexeddb-storage", () => ({
  clearOutboxDatabase,
  IndexedDbOutboxStorage: { open: openStorage },
  outboxDatabaseName: (key: string) => `polaris-outbox-${key}`,
}));
vi.mock("../thumbnail-store", () => ({
  wipeThumbnails: vi.fn(() => Promise.resolve()),
}));

import { openOutboxStore, wipeOutboxStore } from "./outbox-store";

const signingKey = { id: "k1", secret: "s".repeat(40) };
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const issuedAt = new Date("2026-10-14T12:00:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

const NAMESPACE: LocalNamespace = {
  coordinatorName: "coordinator",
  databaseFile: "database.sqlite3",
  key: "key",
  organizationId: "org-store",
  userId: "user-store",
};

function leaseFor(userId: string, organizationId: string) {
  return signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create"],
      deviceId,
      epoch: 0,
      expiresAt: new Date(issuedAt.getTime() + 72 * 3_600_000),
      grantId: uuid(900),
      issuedAt,
      organizationId,
      userId,
    }),
    signingKey
  );
}

async function input(
  overrides: Partial<OutboxCommandInput> = {}
): Promise<OutboxCommandInput> {
  return {
    baseVersion: null,
    commandId: uuid(1),
    deviceId,
    lease: await leaseFor(NAMESPACE.userId, NAMESPACE.organizationId),
    organizationId: NAMESPACE.organizationId,
    payload: {},
    type: "sale.confirm",
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date(issuedAt.getTime() + 3_600_000),
    toFake: ["Date"],
  });
  clearOutboxDatabase.mockReset();
  closeStorage.mockReset();
  openStorage.mockReset();
  const storage = new MemoryOutboxStorage();
  openStorage.mockResolvedValue(
    Object.assign(storage, { close: closeStorage })
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("openOutboxStore", () => {
  it("opens the database named after the namespace key", async () => {
    await openOutboxStore(NAMESPACE, deviceId);

    expect(openStorage).toHaveBeenCalledExactlyOnceWith("polaris-outbox-key");
  });

  it("closes the storage it opened when the store is closed", async () => {
    const store = await openOutboxStore(NAMESPACE, deviceId);

    store.close();

    expect(closeStorage).toHaveBeenCalledOnce();
  });

  it("queues a command made for the namespace", async () => {
    const store = await openOutboxStore(NAMESPACE, deviceId);

    const queued = await store.outbox.enqueue(await input());

    expect(queued.organizationId).toBe("org-store");
    expect(queued.status).toBe("pending");
  });

  it("refuses a command of another organization", async () => {
    const store = await openOutboxStore(NAMESPACE, deviceId);

    await expect(
      store.outbox.enqueue(await input({ organizationId: "org-other" }))
    ).rejects.toMatchObject({ reason: "wrong_namespace" });
  });

  it("refuses a lease signed for another user of the same organization", async () => {
    const store = await openOutboxStore(NAMESPACE, deviceId);
    const lease = await leaseFor("user-other", NAMESPACE.organizationId);

    await expect(
      store.outbox.enqueue(await input({ lease }))
    ).rejects.toMatchObject({ reason: "mismatch" });
  });

  it("refuses a command made for another device", async () => {
    const store = await openOutboxStore(NAMESPACE, uuid(0xd2));

    await expect(store.outbox.enqueue(await input())).rejects.toMatchObject({
      reason: "wrong_namespace",
    });
  });
});

describe("wipeOutboxStore: a queue of one command", () => {
  it("refuses to drop a single queued command the person did not choose to discard", async () => {
    clearOutboxDatabase.mockImplementation(
      (_name: string, allow: (pending: number) => void) => {
        allow(1);
        return Promise.resolve(1);
      }
    );

    await expect(
      wipeOutboxStore(NAMESPACE, { discardPending: false })
    ).rejects.toMatchObject({
      message: "outbox_has_pending_commands",
      name: "PendingCommandsError",
      pending: 1,
    });
  });
});
