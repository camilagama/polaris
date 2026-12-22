import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";
import { createOfflineProduct, restorePendingProducts } from "./product-create";
import { FakeWriter } from "./test-support";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const now = new Date("2026-10-14T12:30:00.000Z");
const outboxNow = new Date("2026-10-14T12:29:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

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
    now: () => outboxNow,
    organizationId,
    storage: new MemoryOutboxStorage(),
    userId,
  });
  const writer = new FakeWriter();
  const create = (input: Parameters<typeof createOfflineProduct>[0]["input"]) =>
    createOfflineProduct({
      deviceId,
      input,
      lease,
      newCommandId: () => uuid(101),
      newProductId: () => uuid(201),
      newVariantId: () => uuid(301),
      now: () => now,
      organizationId,
      outbox,
      writer,
    });
  return { create, outbox, writer };
}

describe("the local rows of a product created offline", () => {
  it("stamp the product and its stock with the moment of the creation", async () => {
    const { create, writer } = await setup();
    const { rows } = await create({
      initialStock: { occurredOn: "2026-10-14", quantity: 3, unitCost: "2" },
      name: "Camiseta",
    });

    expect(rows.product.updatedAt).toBe(now.toISOString());
    expect(rows.inventory?.updatedAt).toBe(now.toISOString());
    expect(writer.data.products.get(uuid(201))).toMatchObject({
      updatedAt: now.toISOString(),
    });
    expect(writer.data.inventory.get(uuid(301))).toMatchObject({
      updatedAt: now.toISOString(),
    });
  });

  it("queue the cost without the spaces around what the person typed", async () => {
    const { create } = await setup();
    const { command } = await create({
      initialStock: {
        occurredOn: "2026-10-14",
        quantity: 3,
        unitCost: "  8.5  ",
      },
      name: "Camiseta",
    });

    expect(command.payload).toMatchObject({
      initialStock: { unitCost: "8.5" },
    });
  });

  it("queue a null cost as null when the person does not know it", async () => {
    const { create } = await setup();
    const { command } = await create({
      initialStock: { occurredOn: "2026-10-14", quantity: 3, unitCost: null },
      name: "Camiseta",
    });

    expect(command.payload).toMatchObject({ initialStock: { unitCost: null } });
  });

  it("are restored with the instant the command was queued", async () => {
    const { create, outbox, writer } = await setup();
    await create({
      initialStock: { occurredOn: "2026-10-14", quantity: 3, unitCost: null },
      name: "Camiseta",
    });
    writer.data.products.clear();
    writer.data.inventory.clear();

    await restorePendingProducts(outbox, writer);

    expect(writer.data.products.get(uuid(201))).toMatchObject({
      updatedAt: outboxNow.toISOString(),
    });
    expect(writer.data.inventory.get(uuid(301))).toMatchObject({
      updatedAt: outboxNow.toISOString(),
    });
  });
});
