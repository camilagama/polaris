import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import { MemoryOutboxStorage } from "../offline/outbox/memory-storage";
import { Outbox } from "../offline/outbox/outbox";
import type { RuntimeContext } from "../offline/runtime/offline-runtime";
import { FakeWriter } from "../offline/test-support";
import { queueOfflineStock } from "./queue-offline-stock";
import type { StockCall } from "./stock-command-model";

const organizationId = "org-1";
const userId = "user-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const productId = "0199c2d0-0000-7000-8000-0000000000f1";
const variantId = "0199c2d0-0000-7000-8000-0000000000b1";
const NOW = new Date("2026-10-14T12:30:00.000Z");
const HOUR = 3_600_000;

// a day before "today", so the device's own date cannot stand in for the one typed
const call = {
  commandId: "0199c2d0-0000-7000-8000-0000000000c1",
  commandVersion: 1 as const,
  occurredOn: "2026-10-09",
  organizationId,
  variantId,
};

async function queued(movement: StockCall) {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["inventory:adjust"],
      deviceId,
      epoch: 0,
      expiresAt: new Date(NOW.getTime() + 24 * HOUR),
      grantId: "0199c2d0-0000-7000-8000-000000000900",
      issuedAt: new Date(NOW.getTime() - HOUR),
      organizationId,
      userId,
    }),
    { id: "k1", secret: "s".repeat(40) }
  );
  const outbox = new Outbox({
    deviceId,
    now: () => NOW,
    organizationId,
    storage: new MemoryOutboxStorage(),
    userId,
  });
  const writer = new FakeWriter();
  await writer.upsert("inventory", [
    {
      productId,
      quantity: 5,
      updatedAt: NOW.toISOString(),
      variantId,
      version: 3,
    },
  ]);
  const stores: RuntimeContext = {
    deviceId,
    lease,
    organizationId,
    outbox,
    writer,
  };
  await queueOfflineStock({ call: movement, stores });
  const { commands } = await outbox.snapshot();
  return commands.map((command) => command.payload);
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("o que o aparelho guarda de cada movimento, para enviar depois", () => {
  it("a entrada guarda o custo e a data que a pessoa digitou", async () => {
    const payloads = await queued({
      action: "receive",
      input: { ...call, quantity: 10, unitCost: "12.50" },
    });

    expect(payloads).toEqual([
      expect.objectContaining({
        occurredOn: "2026-10-09",
        quantity: 10,
        unitCost: "12.500000",
      }),
    ]);
  });

  it("a contagem que sobra unidades guarda o custo informado para elas", async () => {
    const payloads = await queued({
      action: "count",
      input: {
        ...call,
        expectedVersion: 3,
        physicalQuantity: 8,
        valuationUnitCost: "4.25",
      },
    });

    expect(payloads).toEqual([
      expect.objectContaining({
        physicalQuantity: 8,
        valuationUnitCost: "4.250000",
      }),
    ]);
  });

  it("a baixa guarda a observação escrita", async () => {
    const payloads = await queued({
      action: "write_off",
      input: {
        ...call,
        quantity: 2,
        reasonCode: "other",
        reasonNote: "Caixa molhada",
      },
    });

    expect(payloads).toEqual([
      expect.objectContaining({
        reasonCode: "other",
        reasonNote: "Caixa molhada",
      }),
    ]);
  });
});
