import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import { buildAttention } from "./attention";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";
import { createOfflineSale } from "./sale-confirm";
import { FakeWriter } from "./test-support";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const variantId = "0199c2d0-0000-7000-8000-0000000000b2";
const productId = "0199c2d0-0000-7000-8000-0000000000f1";
const now = new Date("2026-10-14T12:30:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

async function refusedSale(code: string) {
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
  await writer.upsert("variants", [
    {
      id: variantId,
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
      quantity: 5,
      updatedAt: now.toISOString(),
      variantId,
      version: 1,
    },
  ]);
  let counter = 0;
  const { command } = await createOfflineSale({
    deviceId,
    lease,
    lines: [{ quantity: 2, variantId }],
    newCommandId: () => {
      counter += 1;
      return uuid(100 + counter);
    },
    now: () => now,
    organizationId,
    outbox,
    payment: { method: "pix" },
    reader: writer,
  });
  await outbox.markSending(command.commandId);
  await outbox.reject(command.commandId, code);
  return { commandId: command.commandId, outbox };
}

describe("the attention item of a refused sale that was already redone", () => {
  it("says the whole sentence the shopkeeper reads before discarding", async () => {
    const { commandId, outbox } = await refusedSale("authorization_revoked");

    const [item] = buildAttention(
      await outbox.snapshot(),
      new Set([commandId])
    ).items;

    expect(item?.redone).toBe(true);
    expect(item?.detail).toBe(
      "Você já refez esta venda: a venda nova foi confirmada ou guardada neste aparelho. Esta, recusada, pode ser descartada sem perder nada."
    );
  });
});
