import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import { OUTBOX_MAX_PENDING, type OutboxCommand } from "./outbox/command";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";
import { createOfflineSale, resubmitRejectedSale } from "./sale-confirm";
import { FakeWriter } from "./test-support";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const productId = "0199c2d0-0000-7000-8000-0000000000f1";
const shirt = "0199c2d0-0000-7000-8000-0000000000b1";
const now = new Date("2026-10-14T12:30:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

async function setup() {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create"],
      deviceId,
      epoch: 0,
      expiresAt: new Date(now.getTime() + 24 * 3_600_000),
      grantId: uuid(900),
      issuedAt: new Date(now.getTime() - 3_600_000),
      organizationId,
      userId,
    }),
    key
  );
  const storage = new MemoryOutboxStorage();
  const outbox = new Outbox({
    deviceId,
    now: () => now,
    organizationId,
    storage,
    userId,
  });
  const writer = new FakeWriter();
  writer.meta = {
    bootstrappedAt: now.toISOString(),
    cursor: "0",
    status: "ready",
    updatedAt: now.toISOString(),
    version: 1,
  };
  await writer.upsert("variants", [
    {
      id: shirt,
      isDefault: true,
      listPrice: "50.00",
      position: null,
      productId,
      sku: null,
      values: [],
    },
  ]);
  await writer.upsert("inventory", [
    {
      productId,
      quantity: 5,
      updatedAt: now.toISOString(),
      variantId: shirt,
      version: 1,
    },
  ]);
  const { command } = await createOfflineSale({
    deviceId,
    lease,
    lines: [{ quantity: 1, variantId: shirt }],
    newCommandId: () => uuid(100),
    now: () => now,
    organizationId,
    outbox,
    payment: { method: "pix" },
    reader: writer,
  });
  await outbox.markSending(command.commandId);
  await outbox.reject(command.commandId, "insufficient_stock");
  return { command, lease, outbox, storage };
}

async function fillTo(
  storage: MemoryOutboxStorage,
  total: number,
  lease: string
) {
  await storage.transaction(async (tx) => {
    const present = (await tx.all()).length;
    for (let n = 1; n <= total - present; n += 1) {
      const filler: OutboxCommand = {
        attempts: 0,
        baseVersion: null,
        commandId: uuid(1000 + n),
        createdAt: now.toISOString(),
        deviceId,
        lastAttemptAt: null,
        lease,
        organizationId,
        payload: { n },
        rejection: null,
        seq: 1000 + n,
        status: "pending",
        type: "sale.confirm",
      };
      // biome-ignore lint/performance/noAwaitInLoops: the in-memory put is synchronous staging
      await tx.put(filler);
    }
  });
}

describe("resubmitRejectedSale on a full queue", () => {
  it("swaps the refused sale at exactly 10,000 commands", async () => {
    const { command, lease, outbox, storage } = await setup();
    await fillTo(storage, OUTBOX_MAX_PENDING, lease);
    expect((await outbox.snapshot()).commands).toHaveLength(OUTBOX_MAX_PENDING);

    const next = await resubmitRejectedSale(outbox, {
      commandId: command.commandId,
      lease,
      newCommandId: () => uuid(500),
    });

    const { commands } = await outbox.snapshot();
    expect(commands).toHaveLength(OUTBOX_MAX_PENDING);
    expect(commands.find((c) => c.commandId === uuid(500))).toMatchObject({
      payload: command.payload,
      status: "pending",
    });
    expect(next.commandId).toBe(uuid(500));
    expect(commands.some((c) => c.commandId === command.commandId)).toBe(false);
  });

  it("swaps it through the queue when there is room", async () => {
    const { command, lease, outbox } = await setup();

    await resubmitRejectedSale(outbox, {
      commandId: command.commandId,
      lease,
      newCommandId: () => uuid(500),
    });

    expect((await outbox.snapshot()).commands.map((c) => c.commandId)).toEqual([
      uuid(500),
    ]);
  });
});
