import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";
import {
  createOfflineSale,
  pendingSales,
  resubmitRejectedSale,
} from "./sale-confirm";
import { FakeWriter } from "./test-support";

const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const productId = "0199c2d0-0000-7000-8000-0000000000f1";
const sock = "0199c2d0-0000-7000-8000-0000000000b2";
const now = new Date("2026-10-14T12:30:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

async function setup(stock: number) {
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
    { id: "k1", secret: "s".repeat(40) }
  );
  const outbox = new Outbox({
    deviceId,
    now: () => now,
    organizationId,
    storage: new MemoryOutboxStorage(),
    userId: "user-1",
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
      id: sock,
      isDefault: true,
      listPrice: "10.00",
      position: null,
      productId,
      sku: null,
      values: [],
    },
  ]);
  await writer.upsert("inventory", [
    {
      productId,
      quantity: stock,
      updatedAt: now.toISOString(),
      variantId: sock,
      version: 1,
    },
  ]);
  let counter = 0;
  const sell = (quantity: number) => {
    counter += 1;
    return createOfflineSale({
      deviceId,
      lease,
      lines: [{ quantity, variantId: sock }],
      newCommandId: () => uuid(100 + counter),
      now: () => now,
      organizationId,
      outbox,
      payment: { method: "pix" },
      reader: writer,
    });
  };
  return { lease, outbox, sell };
}

describe("a sale refused because of the account", () => {
  it.each([
    "authorization_revoked",
    "capability_not_in_lease",
    "entitlement_changed",
    "invalid_creation_time",
    "lease_invalid",
    "session_changed",
    "wrong_device",
  ])("%s needs attention and cannot be sent again from here", async (code) => {
    const { lease, outbox, sell } = await setup(5);
    const { command } = await sell(1);
    await outbox.markSending(command.commandId);
    await outbox.reject(command.commandId, code);

    expect((await pendingSales(outbox))[0]).toMatchObject({
      code,
      state: "needs_attention",
    });
    await expect(
      resubmitRejectedSale(outbox, {
        commandId: command.commandId,
        lease,
      })
    ).rejects.toThrow("sale_needs_attention");
  });

  it("a refusal about the sale itself stays rejected and can be sent again", async () => {
    const { lease, outbox, sell } = await setup(5);
    const { command } = await sell(1);
    await outbox.markSending(command.commandId);
    await outbox.reject(command.commandId, "insufficient_stock");

    expect((await pendingSales(outbox))[0]?.state).toBe("rejected");
    await expect(
      resubmitRejectedSale(outbox, {
        commandId: command.commandId,
        lease,
      })
    ).resolves.toMatchObject({ status: "pending" });
  });
});

describe("the warning about the local stock", () => {
  it("does not warn when the sale takes exactly what the copy shows", async () => {
    const { sell } = await setup(3);

    expect((await sell(3)).warnings).toEqual([]);
  });

  it("warns once the sale asks for one more than the copy shows", async () => {
    const { sell } = await setup(3);

    expect((await sell(4)).warnings).toEqual([
      { available: 3, requested: 4, variantId: sock },
    ]);
  });
});
