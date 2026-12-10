import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import { attemptLogout, type LogoutWorkspace } from "./logout-guard";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";

const key = { id: "k1", secret: "s".repeat(40) };
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const now = new Date("2026-10-14T12:30:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

async function queuedWorkspace(): Promise<LogoutWorkspace> {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create"],
      deviceId,
      epoch: 0,
      expiresAt: new Date(now.getTime() + 24 * 3_600_000),
      grantId: uuid(900),
      issuedAt: new Date(now.getTime() - 3_600_000),
      organizationId,
      userId: "user-1",
    }),
    key
  );
  const outbox = new Outbox({
    deviceId,
    now: () => now,
    organizationId,
    storage: new MemoryOutboxStorage(),
    userId: "user-1",
  });
  await outbox.enqueue({
    baseVersion: null,
    commandId: uuid(101),
    deviceId,
    lease,
    organizationId,
    payload: { items: [], occurredAt: now.toISOString() },
    type: "sale.confirm",
  });
  return {
    label: "Loja",
    outbox,
    purge: () => Promise.resolve(),
    trySync: () => Promise.resolve(),
  };
}

describe("logging out when the server was reached but took nothing", () => {
  it("is blocked as still pending, not as refused, when nothing was rejected", async () => {
    const outcome = await attemptLogout([await queuedWorkspace()]);

    expect(outcome).toMatchObject({
      blocked: [{ pending: 1, reason: "still_pending", total: 1 }],
      status: "blocked",
    });
  });
});
