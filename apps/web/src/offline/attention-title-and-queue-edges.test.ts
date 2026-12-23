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

const DEFAULT_DETAIL =
  "O Polaris recusou este registro. Refaça o registro com os dados atuais e descarte este.";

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

describe("the title of a refused registration that names no one", () => {
  it.each([
    ["customer.create", "Cliente"],
    ["customer.update", "Alteração do cliente"],
    ["product.create", "Produto"],
  ])("has no trailing space for a %s without a name", async (type, title) => {
    const { enqueue, outbox, refuse } = await setup();
    const command = await enqueue(type, {});
    await refuse(command.commandId, "sku_conflict");

    const [item] = buildAttention(await outbox.snapshot()).items;

    expect(item?.title).toBe(title);
  });

  it("is still built when the command has no payload at all", async () => {
    const { enqueue, outbox, refuse } = await setup();
    const command = await enqueue("customer.create", null);
    await refuse(command.commandId, "id_conflict");

    const [item] = buildAttention(await outbox.snapshot()).items;

    expect(item?.title).toBe("Cliente");
  });
});

describe("a sale paid in parts refused for a code the device does not know", () => {
  it("gets the generic text, not the one of a split sale refused as invalid_payload", async () => {
    const { enqueue, outbox, refuse } = await setup();
    const command = await enqueue("sale.confirm", {
      items: [],
      payments: [
        { amount: "5.00", method: "pix", paymentProfile: null },
        { amount: "15.00", method: "cash", paymentProfile: null },
      ],
    });
    await refuse(command.commandId, "something_else");

    const [item] = buildAttention(await outbox.snapshot()).items;

    expect(item?.cause).toBe("other");
    expect(item?.detail).toBe(DEFAULT_DETAIL);
  });
});

describe("what waits behind a refused command", () => {
  it("counts only the commands still pending, not one already being sent", async () => {
    const { enqueue, outbox, refuse } = await setup();
    const refused = await enqueue("product.create", { name: "Camiseta" });
    const sending = await enqueue("product.create", { name: "Meia" });
    await enqueue("product.create", { name: "Boné" });
    await refuse(refused.commandId, "sku_conflict");
    await outbox.markSending(sending.commandId);

    const summary = buildAttention(await outbox.snapshot());

    expect(summary.items).toHaveLength(1);
    expect(summary.waitingBehind).toBe(1);
  });
});
