import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../../lib/offline-lease-token";
import {
  OUTBOX_MAX_PENDING,
  type OutboxCommand,
  type OutboxCommandInput,
} from "./command";
import { MemoryOutboxStorage } from "./memory-storage";
import {
  OfflineLeaseUnusableError,
  Outbox,
  OutboxCommandConflictError,
  OutboxCommandNotFoundError,
  OutboxCommandStateError,
  OutboxFullError,
  type OutboxStorage,
  type OutboxTransaction,
} from "./outbox";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const issuedAt = new Date("2026-10-14T12:00:00.000Z");
const during = new Date(issuedAt.getTime() + 3_600_000);
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

function leaseFor(overrides: { deviceId?: string; expiresAt?: Date } = {}) {
  return signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create"],
      deviceId: overrides.deviceId ?? deviceId,
      epoch: 0,
      expiresAt:
        overrides.expiresAt ?? new Date(issuedAt.getTime() + 72 * 3_600_000),
      grantId: uuid(900),
      issuedAt,
      organizationId,
      userId,
    }),
    key
  );
}

async function input(
  n: number,
  overrides: Partial<OutboxCommandInput> = {}
): Promise<OutboxCommandInput> {
  return {
    baseVersion: null,
    commandId: uuid(n),
    deviceId,
    lease: await leaseFor(),
    organizationId,
    payload: { items: [{ quantity: n, variantId: uuid(100 + n) }] },
    type: "sale.confirm",
    ...overrides,
  };
}

function outboxOn(storage: OutboxStorage) {
  return new Outbox({
    deviceId,
    now: () => during,
    organizationId,
    storage,
    userId,
  });
}

async function refuse(outbox: Outbox, n: number) {
  await outbox.enqueue(await input(n));
  await outbox.markSending(uuid(n));
  await outbox.reject(uuid(n), "insufficient_stock");
}

function failingDelete(inner: MemoryOutboxStorage): OutboxStorage {
  return {
    transaction: (work) =>
      inner.transaction((tx) => {
        const broken: OutboxTransaction = {
          ...tx,
          delete: () => Promise.reject(new Error("storage_down")),
        };
        return work(broken);
      }),
  };
}

const ids = (commands: OutboxCommand[]) => commands.map((c) => c.commandId);

describe("Outbox.replace", () => {
  it("puts the new command at the end and removes the old one", async () => {
    const outbox = outboxOn(new MemoryOutboxStorage());
    await refuse(outbox, 1);
    await outbox.enqueue(await input(2));

    const next = await outbox.replace(uuid(1), await input(3));

    const { commands } = await outbox.snapshot();
    expect(ids(commands)).toEqual([uuid(2), uuid(3)]);
    expect(next).toMatchObject({
      attempts: 0,
      commandId: uuid(3),
      rejection: null,
      status: "pending",
    });
    expect(commands.every((c) => c.seq <= next.seq)).toBe(true);
    expect(next.seq).toBe(Math.max(...commands.map((c) => c.seq)));
  });

  it("is atomic: a failure while removing the old command leaves the queue as it was", async () => {
    const inner = new MemoryOutboxStorage();
    await refuse(outboxOn(inner), 1);
    const before = await outboxOn(inner).snapshot();

    await expect(
      outboxOn(failingDelete(inner)).replace(uuid(1), await input(2))
    ).rejects.toThrow("storage_down");

    expect(await outboxOn(inner).snapshot()).toEqual(before);
    expect(before.commands[0]?.rejection?.code).toBe("insufficient_stock");
  });

  it.each(["pending", "sending"] as const)(
    "refuses an old command that is %s and changes nothing",
    async (state) => {
      const outbox = outboxOn(new MemoryOutboxStorage());
      await refuse(outbox, 1);
      await outbox.retry(uuid(1));
      if (state === "sending") {
        await outbox.markSending(uuid(1));
      }
      const before = await outbox.snapshot();

      await expect(
        outbox.replace(uuid(1), await input(2))
      ).rejects.toBeInstanceOf(OutboxCommandStateError);

      expect(await outbox.snapshot()).toEqual(before);
    }
  );

  it("refuses an old command that does not exist", async () => {
    const outbox = outboxOn(new MemoryOutboxStorage());
    await expect(
      outbox.replace(uuid(1), await input(2))
    ).rejects.toBeInstanceOf(OutboxCommandNotFoundError);
    expect((await outbox.snapshot()).commands).toEqual([]);
  });

  it("refuses a new command ID that is already queued and changes nothing", async () => {
    const outbox = outboxOn(new MemoryOutboxStorage());
    await refuse(outbox, 1);
    await outbox.enqueue(await input(2));
    const before = await outbox.snapshot();

    await expect(
      outbox.replace(uuid(1), await input(2))
    ).rejects.toBeInstanceOf(OutboxCommandConflictError);

    expect(await outbox.snapshot()).toEqual(before);
  });

  it.each([
    [
      "expired",
      () => leaseFor({ expiresAt: new Date(issuedAt.getTime() + 1000) }),
    ],
    ["another device", () => leaseFor({ deviceId: uuid(777) })],
  ])(
    "refuses a lease that is %s and keeps the old command",
    async (_name, lease) => {
      const outbox = outboxOn(new MemoryOutboxStorage());
      await refuse(outbox, 1);
      const before = await outbox.snapshot();

      await expect(
        outbox.replace(uuid(1), await input(2, { lease: await lease() }))
      ).rejects.toBeInstanceOf(OfflineLeaseUnusableError);

      expect(await outbox.snapshot()).toEqual(before);
    }
  );

  it("refuses when the queue would still be over the limit after the swap", async () => {
    const storage = new MemoryOutboxStorage();
    const outbox = outboxOn(storage);
    await refuse(outbox, 1);
    const base = await input(0);
    await storage.transaction(async (tx) => {
      for (let n = 1; n <= OUTBOX_MAX_PENDING; n += 1) {
        const filler: OutboxCommand = {
          ...base,
          commandId: uuid(1000 + n),
          attempts: 0,
          createdAt: during.toISOString(),
          lastAttemptAt: null,
          rejection: null,
          seq: 1000 + n,
          status: "pending",
        };
        // biome-ignore lint/performance/noAwaitInLoops: the in-memory put is synchronous staging
        await tx.put(filler);
      }
    });
    const before = await outbox.snapshot();

    await expect(
      outbox.replace(uuid(1), await input(2))
    ).rejects.toBeInstanceOf(OutboxFullError);

    expect(await outbox.snapshot()).toEqual(before);
  });
});
