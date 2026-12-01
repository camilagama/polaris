import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";
import { createOfflineSale, MissingSalePriceError } from "./sale-confirm";
import { FakeWriter } from "./test-support";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const productId = "0199c2d0-0000-7000-8000-0000000000f1";
const shirt = "0199c2d0-0000-7000-8000-0000000000b1";
const unpriced = "0199c2d0-0000-7000-8000-0000000000b3";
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
  const outbox = new Outbox({
    deviceId,
    now: () => now,
    organizationId,
    storage: new MemoryOutboxStorage(),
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
  for (const [id, price] of [
    [shirt, "50.00"],
    [unpriced, null],
  ] as const) {
    // biome-ignore lint/performance/noAwaitInLoops: fixtures are written in order
    await writer.upsert("variants", [
      {
        id,
        isDefault: true,
        listPrice: price,
        position: null,
        productId,
        sku: null,
        values: [],
      },
    ]);
  }
  let counter = 0;
  const sell = (lines: Parameters<typeof createOfflineSale>[0]["lines"]) => {
    counter += 1;
    const n = counter;
    return createOfflineSale({
      deviceId,
      lease,
      lines,
      newCommandId: () => uuid(100 + n),
      now: () => now,
      organizationId,
      outbox,
      payment: { method: "pix" },
      reader: writer,
    });
  };
  return { outbox, sell };
}

describe("the prices of a sale made offline", () => {
  it("refuses a line with only a list price when the variant has none, and queues nothing", async () => {
    const { outbox, sell } = await setup();
    await expect(
      sell([{ listedUnitPrice: "9.00", quantity: 1, variantId: unpriced }])
    ).rejects.toBeInstanceOf(MissingSalePriceError);
    expect((await outbox.snapshot()).commands).toHaveLength(0);
  });

  it("keeps both prices as given when the variant has no list price", async () => {
    const { sell } = await setup();
    const sale = await sell([
      {
        chargedUnitPrice: "7.50",
        listedUnitPrice: "9.00",
        quantity: 1,
        variantId: unpriced,
      },
    ]);
    expect(sale.command.payload).toMatchObject({
      items: [{ chargedUnitPrice: "7.50", listedUnitPrice: "9.00" }],
    });
  });

  it("charges the variant's list price when the line gives only a list price", async () => {
    const { sell } = await setup();
    const sale = await sell([
      { listedUnitPrice: "60.00", quantity: 1, variantId: shirt },
    ]);
    expect(sale.command.payload).toMatchObject({
      items: [{ chargedUnitPrice: "50.00", listedUnitPrice: "60.00" }],
    });
  });
});
