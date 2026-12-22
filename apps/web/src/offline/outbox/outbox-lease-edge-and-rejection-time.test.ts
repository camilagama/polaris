import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../../lib/offline-lease-token";
import { MemoryOutboxStorage } from "./memory-storage";
import { OfflineLeaseUnusableError, Outbox } from "./outbox";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const issuedAt = new Date("2026-10-14T12:00:00.000Z");
const expiresAt = new Date("2026-10-14T13:00:00.000Z");
const commandId = "0199c2d0-0000-7000-8000-000000000001";

async function lease() {
  return await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create"],
      deviceId,
      epoch: 0,
      expiresAt,
      grantId: "0199c2d0-0000-7000-8000-000000000900",
      issuedAt,
      organizationId,
      userId,
    }),
    key
  );
}

function outboxAt(now: () => Date) {
  return new Outbox({
    deviceId,
    now,
    organizationId,
    storage: new MemoryOutboxStorage(),
    userId,
  });
}

async function command() {
  return {
    baseVersion: null,
    commandId,
    deviceId,
    lease: await lease(),
    organizationId,
    payload: { items: [] },
    type: "sale.confirm",
  };
}

describe("the offline lease at the instant it ends", () => {
  it("refuses a new command at the exact second the lease expires", async () => {
    const outbox = outboxAt(() => new Date(expiresAt));
    const error = await outbox.enqueue(await command()).catch((e) => e);
    expect(error).toBeInstanceOf(OfflineLeaseUnusableError);
    expect(error.reason).toBe("expired");
    expect((await outbox.snapshot()).commands).toEqual([]);
  });

  it("still accepts one a second before the lease expires", async () => {
    const outbox = outboxAt(() => new Date(expiresAt.getTime() - 1000));
    const queued = await outbox.enqueue(await command());
    expect(queued.status).toBe("pending");
  });
});

describe("when a refusal is recorded", () => {
  it("keeps the instant of the refusal, not of the queueing or of the send", async () => {
    let clock = new Date("2026-10-14T12:10:00.000Z");
    const outbox = outboxAt(() => clock);
    await outbox.enqueue(await command());
    clock = new Date("2026-10-14T12:20:00.000Z");
    await outbox.markSending(commandId);
    clock = new Date("2026-10-14T12:30:00.000Z");

    const refused = await outbox.reject(commandId, "insufficient_stock");

    expect(refused.rejection).toEqual({
      at: "2026-10-14T12:30:00.000Z",
      code: "insufficient_stock",
    });
    expect((await outbox.snapshot()).blockedBy?.rejection?.at).toBe(
      "2026-10-14T12:30:00.000Z"
    );
  });
});
