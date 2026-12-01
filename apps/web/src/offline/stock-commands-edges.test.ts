import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import type { OutboxCommand } from "./outbox/command";
import { MemoryOutboxStorage } from "./outbox/memory-storage";
import { Outbox } from "./outbox/outbox";
import {
  applyQueuedStock,
  countStockOffline,
  effectiveStock,
  InsufficientLocalStockError,
  receiveStockOffline,
  writeOffStockOffline,
} from "./stock-commands";
import { FakeWriter } from "./test-support";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const variantId = "0199c2d0-0000-7000-8000-0000000000b2";
const otherVariantId = "0199c2d0-0000-7000-8000-0000000000b3";
const productId = "0199c2d0-0000-7000-8000-0000000000f1";
const now = new Date("2026-10-14T12:30:00.000Z");
const occurredOn = "2026-10-14";
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

async function setup(initial: { quantity: number; version: number }) {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["inventory:adjust"],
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
  await writer.upsert("inventory", [
    {
      productId,
      quantity: initial.quantity,
      updatedAt: now.toISOString(),
      variantId,
      version: initial.version,
    },
  ]);
  let counter = 0;
  const base = () => {
    counter += 1;
    return {
      deviceId,
      lease,
      newCommandId: () => uuid(100 + counter),
      now: () => now,
      occurredOn,
      organizationId,
      outbox,
      reader: writer,
      variantId,
    };
  };
  const stock = () => effectiveStock(outbox, writer, variantId);
  return { base, outbox, stock };
}

const queuedSale = (
  quantity: number,
  overrides: Partial<OutboxCommand> = {},
  saleVariantId = variantId
): OutboxCommand =>
  ({
    attempts: 0,
    baseVersion: null,
    commandId: uuid(700),
    createdAt: now.toISOString(),
    deviceId,
    lastAttemptAt: null,
    lease: "x",
    organizationId,
    payload: { items: [{ quantity, variantId: saleVariantId }] },
    rejection: null,
    seq: 1,
    status: "pending",
    type: "sale.confirm",
    ...overrides,
  }) as unknown as OutboxCommand;

describe("a contagem contra uma versão do saldo", () => {
  it("é recusada, sem entrar na fila, quando a versão revisada é menor ou maior que a do saldo", async () => {
    const { base, outbox } = await setup({ quantity: 10, version: 3 });

    await expect(
      countStockOffline({ ...base(), expectedVersion: 2, physicalQuantity: 8 })
    ).rejects.toMatchObject({ name: "StaleLocalCountError" });
    await expect(
      countStockOffline({ ...base(), expectedVersion: 4, physicalQuantity: 8 })
    ).rejects.toMatchObject({ name: "StaleLocalCountError" });

    expect((await outbox.snapshot()).commands).toEqual([]);
  });

  it("entra com a versão igual à do saldo e leva essa versão como baseVersion", async () => {
    const { base, outbox } = await setup({ quantity: 10, version: 3 });

    const { command } = await countStockOffline({
      ...base(),
      expectedVersion: 3,
      physicalQuantity: 8,
    });

    expect(command.baseVersion).toBe(3);
    expect((await outbox.snapshot()).commands).toHaveLength(1);
  });

  it("sem expectedVersion conta contra o saldo que o aparelho mostra", async () => {
    const { base, outbox } = await setup({ quantity: 10, version: 3 });

    const { command } = await countStockOffline({
      ...base(),
      physicalQuantity: 8,
    });

    expect(command.baseVersion).toBe(3);
    expect((await outbox.snapshot()).commands).toHaveLength(1);
  });
});

describe("a versão da contagem é a efetiva, com a fila", () => {
  it("depois de uma entrada guardada a versão 3 é recusada e a 4 entra", async () => {
    const { base, outbox } = await setup({ quantity: 10, version: 3 });
    await receiveStockOffline({ ...base(), quantity: 5, unitCost: "2" });

    await expect(
      countStockOffline({ ...base(), expectedVersion: 3, physicalQuantity: 8 })
    ).rejects.toMatchObject({ name: "StaleLocalCountError" });
    expect((await outbox.snapshot()).commands).toHaveLength(1);

    const { command } = await countStockOffline({
      ...base(),
      expectedVersion: 4,
      physicalQuantity: 8,
    });
    expect(command.baseVersion).toBe(4);
    expect((await outbox.snapshot()).commands).toHaveLength(2);
  });
});

describe("a baixa no limite do saldo efetivo", () => {
  it("de exatos 10 sobre 10 entra e deixa saldo 0; a seguinte de 1 é recusada", async () => {
    const { base, outbox, stock } = await setup({ quantity: 10, version: 3 });

    await writeOffStockOffline({
      ...base(),
      quantity: 10,
      reasonCode: "lost",
    });
    expect(await stock()).toEqual({ quantity: 0, version: 4 });

    await expect(
      writeOffStockOffline({ ...base(), quantity: 1, reasonCode: "lost" })
    ).rejects.toBeInstanceOf(InsufficientLocalStockError);
    expect((await outbox.snapshot()).commands).toHaveLength(1);
  });

  it("lê o saldo da fila: com uma baixa de 6 guardada, a de 5 é recusada e a de 4 entra", async () => {
    const { base, stock } = await setup({ quantity: 10, version: 3 });
    await writeOffStockOffline({ ...base(), quantity: 6, reasonCode: "lost" });

    await expect(
      writeOffStockOffline({ ...base(), quantity: 5, reasonCode: "lost" })
    ).rejects.toBeInstanceOf(InsufficientLocalStockError);

    await writeOffStockOffline({ ...base(), quantity: 4, reasonCode: "lost" });
    expect(await stock()).toEqual({ quantity: 0, version: 5 });
  });
});

describe("a venda guardada maior que o saldo", () => {
  const snapshot = { quantity: 2, version: 1 };

  it("deixa 0, nunca negativo, e sobe a versão em 1", () => {
    expect(applyQueuedStock(snapshot, [queuedSale(5)], variantId)).toEqual({
      quantity: 0,
      version: 2,
    });
  });

  it("de 2 sobre saldo 2 também deixa 0 com a versão 2", () => {
    expect(applyQueuedStock(snapshot, [queuedSale(2)], variantId)).toEqual({
      quantity: 0,
      version: 2,
    });
  });

  it("recusada pelo servidor não conta", () => {
    const rejected = queuedSale(5, {
      rejection: { at: now.toISOString(), code: "insufficient_stock" },
      status: "rejected",
    });
    expect(applyQueuedStock(snapshot, [rejected], variantId)).toEqual(snapshot);
  });

  it("de outra variante não conta", () => {
    expect(
      applyQueuedStock(snapshot, [queuedSale(5, {}, otherVariantId)], variantId)
    ).toEqual(snapshot);
  });
});
