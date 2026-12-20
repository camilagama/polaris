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

describe("the title of a refused stock movement", () => {
  it.each([
    ["stock.count", { physicalQuantity: 3 }, "Contagem de estoque: 3"],
    ["stock.write_off", { quantity: 1234 }, "Baixa de estoque: 1.234"],
    ["stock.adjust", { quantity: 2 }, "Movimento de estoque: 2"],
  ])("names a %s and its quantity", async (type, payload, title) => {
    const { enqueue, outbox, refuse } = await setup();
    const command = await enqueue(type, payload);
    await refuse(command.commandId, "inventory_version_conflict");

    const [item] = buildAttention(await outbox.snapshot()).items;

    expect(item?.kind).toBe("stock");
    expect(item?.title).toBe(title);
  });
});
