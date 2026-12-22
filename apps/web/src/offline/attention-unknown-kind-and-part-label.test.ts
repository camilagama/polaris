import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import { buildAttention } from "./attention";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const now = new Date("2026-10-14T12:30:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

async function setup() {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create", "inventory:adjust"],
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
  const refuse = async (commandId: string, code: string) => {
    await outbox.markSending(commandId);
    await outbox.reject(commandId, code);
  };
  return { enqueue, outbox, refuse };
}

describe("a refused command of a type the panel does not own", () => {
  it("is not listed as a stock movement and holds nothing up", async () => {
    const { enqueue, outbox, refuse } = await setup();
    const cancel = await enqueue("sale.cancel", { saleId: uuid(500) });
    await refuse(cancel.commandId, "sku_conflict");
    await enqueue("customer.create", { customerId: uuid(501), name: "Ana" });

    const summary = buildAttention(await outbox.snapshot());

    expect(summary.items).toEqual([]);
    expect(summary.waitingBehind).toBe(0);
  });
});

describe("the title of a sale paid in parts whose method the device cannot name", () => {
  it.each([
    ["an unknown method", { method: "boleto" }],
    ["a part without a method", {}],
  ])("calls %s Outro", async (_label, second) => {
    const { enqueue, outbox, refuse } = await setup();
    const command = await enqueue("sale.confirm", {
      items: [{ quantity: 1 }],
      payments: [{ method: "pix" }, second],
    });
    await refuse(command.commandId, "insufficient_stock");

    const [item] = buildAttention(await outbox.snapshot()).items;

    expect(item?.title).toBe("Venda de 1 item · Pix + Outro");
  });
});
