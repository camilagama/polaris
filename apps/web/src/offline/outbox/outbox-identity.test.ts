import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../../lib/offline-lease-token";
import {
  OUTBOX_MAX_PENDING,
  type OutboxCommand,
  type OutboxCommandInput,
  sameOutboxCommand,
} from "./command";
import { MemoryOutboxStorage } from "./memory-storage";
import { Outbox, OutboxCommandConflictError } from "./outbox";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const issuedAt = new Date("2026-10-14T12:00:00.000Z");
const expiresAt = new Date(issuedAt.getTime() + 72 * 3_600_000);
const renewedAt = new Date(issuedAt.getTime() + 2 * 3_600_000);
const renewedExpiresAt = new Date(renewedAt.getTime() + 72 * 3_600_000);
const during = new Date(issuedAt.getTime() + 3_600_000);
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

async function leaseFor(from: Date, until: Date) {
  return await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create"],
      deviceId,
      epoch: 0,
      expiresAt: until,
      grantId: uuid(900),
      issuedAt: from,
      organizationId,
      userId,
    }),
    key
  );
}

async function command(
  n: number,
  overrides: Partial<OutboxCommandInput> = {}
): Promise<OutboxCommandInput> {
  return {
    baseVersion: null,
    commandId: uuid(n),
    deviceId,
    lease: await leaseFor(issuedAt, expiresAt),
    organizationId,
    payload: { items: [{ quantity: n, variantId: uuid(100 + n) }] },
    type: "sale.confirm",
    ...overrides,
  };
}

function outboxWith(storage: MemoryOutboxStorage) {
  return new Outbox({
    deviceId,
    now: () => during,
    organizationId,
    storage,
    userId,
  });
}

function stored(n: number, lease: string): OutboxCommand {
  return {
    attempts: 0,
    baseVersion: null,
    commandId: uuid(n),
    createdAt: during.toISOString(),
    deviceId,
    lastAttemptAt: null,
    lease,
    organizationId,
    payload: { n },
    rejection: null,
    seq: n,
    status: "pending",
    type: "sale.confirm",
  };
}

async function seed(storage: MemoryOutboxStorage, count: number) {
  const lease = await leaseFor(issuedAt, expiresAt);
  await storage.transaction(async (tx) => {
    for (let n = 1; n <= count; n += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: the in-memory put is synchronous staging
      await tx.put(stored(n, lease));
    }
  });
}

async function failure(work: Promise<unknown>) {
  return await work.then(
    () => null,
    (error: unknown) => error
  );
}

describe("sameOutboxCommand", () => {
  it("treats the same command as the same, whatever the key order or the lease", async () => {
    const base = await command(1, { payload: { a: 1, b: { c: 2, d: 3 } } });
    expect(sameOutboxCommand(base, { ...base })).toBe(true);
    expect(
      sameOutboxCommand(base, {
        ...base,
        payload: JSON.parse('{"b":{"d":3,"c":2},"a":1}'),
      })
    ).toBe(true);
    expect(
      sameOutboxCommand(base, {
        ...base,
        lease: await leaseFor(renewedAt, renewedExpiresAt),
      })
    ).toBe(true);
  });

  it("tells commands apart by each of the six fields that identify them", async () => {
    const base = await command(1, { baseVersion: 1, payload: { a: 1 } });
    const other = {
      baseVersion: { ...base, baseVersion: 2 },
      baseVersionFromNull: { ...base, baseVersion: null },
      commandId: { ...base, commandId: uuid(2) },
      deviceId: { ...base, deviceId: uuid(777) },
      organizationId: { ...base, organizationId: "other-org" },
      payload: { ...base, payload: { a: 2 } },
      type: { ...base, type: "sale.cancel" },
    };
    for (const [name, changed] of Object.entries(other)) {
      expect(sameOutboxCommand(base, changed), name).toBe(false);
    }
    const zero = await command(1, { baseVersion: 0 });
    expect(sameOutboxCommand(zero, { ...zero, baseVersion: null })).toBe(false);
    expect(sameOutboxCommand(zero, { ...zero, baseVersion: 0 })).toBe(true);
  });
});

describe("outbox retry with a renewed lease", () => {
  it("returns the stored command and keeps one in the queue", async () => {
    const storage = new MemoryOutboxStorage();
    const outbox = outboxWith(storage);
    const first = await outbox.enqueue(await command(1));
    const renewed = await leaseFor(renewedAt, renewedExpiresAt);
    expect(renewed).not.toBe(first.lease);

    const again = await outbox.enqueue(await command(1, { lease: renewed }));

    expect(again).toEqual(first);
    expect(again.lease).toBe(first.lease);
    expect(again.seq).toBe(first.seq);
    expect((await outbox.snapshot()).commands).toHaveLength(1);
  });

  it("returns the stored command for the original lease after it expired, but refuses a new one", async () => {
    const storage = new MemoryOutboxStorage();
    const first = await outboxWith(storage).enqueue(await command(1));
    const later = new Outbox({
      deviceId,
      now: () => new Date(expiresAt.getTime() + 1000),
      organizationId,
      storage,
      userId,
    });

    const again = await later.enqueue(await command(1));
    const fresh = await failure(later.enqueue(await command(2)));

    expect(again).toEqual(first);
    expect((fresh as Error).name).toBe("OfflineLeaseUnusableError");
    expect((await later.snapshot()).commands).toHaveLength(1);
  });

  it("rejects the same ID with another type or base version, even with the renewed lease", async () => {
    const outbox = outboxWith(new MemoryOutboxStorage());
    await outbox.enqueue(await command(1, { baseVersion: 1 }));
    const renewed = await leaseFor(renewedAt, renewedExpiresAt);

    const otherType = await failure(
      outbox.enqueue(
        await command(1, {
          baseVersion: 1,
          lease: renewed,
          type: "sale.cancel",
        })
      )
    );
    const otherBase = await failure(
      outbox.enqueue(await command(1, { baseVersion: 2, lease: renewed }))
    );
    const nullBase = await failure(
      outbox.enqueue(await command(1, { baseVersion: null, lease: renewed }))
    );

    expect(otherType).toBeInstanceOf(OutboxCommandConflictError);
    expect(otherBase).toBeInstanceOf(OutboxCommandConflictError);
    expect(nullBase).toBeInstanceOf(OutboxCommandConflictError);
    expect((await outbox.snapshot()).commands).toHaveLength(1);
  });
});

describe("outbox capacity", () => {
  it("fixes the capacity at 10,000 commands", () => {
    expect(OUTBOX_MAX_PENDING).toBe(10_000);
  });

  it("refuses the 10,001st command and leaves the queue untouched", async () => {
    const storage = new MemoryOutboxStorage();
    await seed(storage, 10_000);
    const outbox = outboxWith(storage);

    const error = await failure(outbox.enqueue(await command(20_000)));

    expect((error as Error).name).toBe("OutboxFullError");
    expect((await outbox.snapshot()).commands).toHaveLength(10_000);
  });

  it("accepts the 10,000th command", async () => {
    const storage = new MemoryOutboxStorage();
    await seed(storage, 9999);
    const outbox = outboxWith(storage);

    const added = await outbox.enqueue(await command(20_000));

    expect(added.status).toBe("pending");
    expect((await outbox.snapshot()).commands).toHaveLength(10_000);
  });

  it("returns an already stored command even when the queue is full", async () => {
    const storage = new MemoryOutboxStorage();
    await seed(storage, 10_000);
    const outbox = outboxWith(storage);
    const [first] = (await outbox.snapshot()).commands;
    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    const again = await outbox.enqueue({
      baseVersion: first.baseVersion,
      commandId: first.commandId,
      deviceId: first.deviceId,
      lease: await leaseFor(renewedAt, renewedExpiresAt),
      organizationId: first.organizationId,
      payload: first.payload,
      type: first.type,
    });

    expect(again).toEqual(first);
    expect((await outbox.snapshot()).commands).toHaveLength(10_000);
  });
});
