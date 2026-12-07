import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";
import {
  discardPendingProduct,
  pendingProducts,
  restorePendingProducts,
} from "./product-create";
import { FakeWriter } from "./test-support";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const now = new Date("2026-10-14T12:30:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

const GOOD = {
  name: "Camiseta",
  productId: uuid(201),
  variantId: uuid(301),
  variantName: "Padrão",
};

async function setup() {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["product:create", "inventory:adjust"],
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
  let counter = 0;
  const enqueue = (type: string, payload: unknown) => {
    counter += 1;
    return outbox.enqueue({
      baseVersion: null,
      commandId: uuid(100 + counter),
      deviceId,
      lease,
      organizationId,
      payload: payload as never,
      type,
    });
  };
  return { enqueue, outbox, writer: new FakeWriter() };
}

const UNREADABLE: ReadonlyArray<readonly [string, unknown]> = [
  ["no payload at all", null],
  ["a payload that is only text", "Camiseta"],
  ["a payload that is a number", 7],
  [
    "a payload with the ids but no name",
    { productId: uuid(202), variantId: uuid(302) },
  ],
  [
    "a payload with the product id and the name but no variant id",
    { name: "Meia", productId: uuid(202) },
  ],
  [
    "a payload with the variant id and the name but no product id",
    { name: "Meia", variantId: uuid(302) },
  ],
  ["a payload with only the product id", { productId: uuid(202) }],
  ["a payload with only the name", { name: "Meia" }],
];

describe("a queued product creation whose payload cannot be read", () => {
  it.each(UNREADABLE)(
    "is not listed as pending when it has %s",
    async (_label, payload) => {
      const { enqueue, outbox } = await setup();
      await enqueue("product.create", GOOD);
      await enqueue("product.create", payload);

      const listed = await pendingProducts(outbox);

      expect(listed.map((product) => product.productId)).toEqual([uuid(201)]);
    }
  );

  it.each(UNREADABLE)(
    "is skipped, and not counted, when the rows are restored and it has %s",
    async (_label, payload) => {
      const { enqueue, outbox, writer } = await setup();
      await enqueue("product.create", GOOD);
      await enqueue("product.create", payload);

      const restored = await restorePendingProducts(outbox, writer);

      expect(restored).toBe(1);
      expect([...writer.data.products.keys()]).toEqual([uuid(201)]);
    }
  );
});

describe("discarding a command that is not a readable pending product", () => {
  it("says it is not a pending product when no command has that id", async () => {
    const { enqueue, outbox, writer } = await setup();
    await enqueue("product.create", GOOD);

    await expect(
      discardPendingProduct(outbox, writer, uuid(999))
    ).rejects.toThrow("not_a_pending_product");
    expect((await outbox.snapshot()).commands).toHaveLength(1);
  });

  it("leaves a command of another type alone even when its payload looks like a product", async () => {
    const { enqueue, outbox, writer } = await setup();
    const other = await enqueue("stock.receive", GOOD);

    await expect(
      discardPendingProduct(outbox, writer, other.commandId)
    ).rejects.toThrow("not_a_pending_product");
    expect((await outbox.snapshot()).commands.map((c) => c.commandId)).toEqual([
      other.commandId,
    ]);
  });

  it.each(UNREADABLE)(
    "discards a product creation that has %s, and the queue moves on",
    async (_label, payload) => {
      const { enqueue, outbox, writer } = await setup();
      const broken = await enqueue("product.create", payload);
      const next = await enqueue("product.create", GOOD);
      await writer.upsert("products", [
        { id: uuid(201), name: "Camiseta" } as never,
        { id: uuid(202), name: "Meia" } as never,
      ]);
      await outbox.markSending(broken.commandId);
      await outbox.reject(broken.commandId, "invalid_payload");
      expect(await outbox.next()).toBeNull();

      await discardPendingProduct(outbox, writer, broken.commandId);

      expect(
        (await outbox.snapshot()).commands.map((c) => c.commandId)
      ).toEqual([next.commandId]);
      expect((await outbox.next())?.commandId).toBe(next.commandId);
      expect([...writer.data.products.keys()]).toEqual([uuid(201), uuid(202)]);
    }
  );

  it("still refuses an unreadable product creation that is being sent", async () => {
    const { enqueue, outbox, writer } = await setup();
    const broken = await enqueue("product.create", null);
    await outbox.markSending(broken.commandId);

    await expect(
      discardPendingProduct(outbox, writer, broken.commandId)
    ).rejects.toThrow("product_is_sending");
    expect((await outbox.snapshot()).commands).toMatchObject([
      { commandId: broken.commandId, status: "sending" },
    ]);
  });
});
