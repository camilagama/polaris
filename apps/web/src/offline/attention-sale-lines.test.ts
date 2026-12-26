import { describe, expect, it } from "vitest";
import { buildAttention, saleLineTexts } from "./attention";
import type { OutboxCommand } from "./outbox/command";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const SHIRT = uuid(10);
const MUG = uuid(11);
const GONE = uuid(12);
const SALE = uuid(500);
const NAMES = new Map([
  [SHIRT, "Camiseta · Azul / M"],
  [MUG, "Caneca"],
]);

const refused = (
  type: string,
  payload: unknown,
  commandId = SALE
): OutboxCommand => ({
  attempts: 1,
  baseVersion: null,
  commandId,
  createdAt: "2026-11-10T20:00:00.000Z",
  deviceId: uuid(1),
  lastAttemptAt: null,
  lease: "lease",
  organizationId: uuid(2),
  payload: payload as OutboxCommand["payload"],
  rejection: { at: "2026-11-10T21:00:00.000Z", code: "insufficient_stock" },
  seq: 1,
  status: "rejected",
  type,
});

const textsOf = (command: OutboxCommand) => {
  const { items } = buildAttention({
    blockedBy: null,
    commands: [command],
  } as never);
  return saleLineTexts(items, NAMES)
    .get(command.commandId)
    ?.map((line) => line.text);
};

describe("the items of a refused sale", () => {
  it("are one line each, with quantity and name, in the order of the sale", () => {
    const items = [
      { quantity: 2, variantId: SHIRT },
      { quantity: 1500, variantId: MUG },
    ];

    expect(textsOf(refused("sale.confirm", { items }))).toEqual([
      "2 × Camiseta · Azul / M",
      "1.500 × Caneca",
    ]);
  });

  it("say that a product is no longer on the device", () => {
    const items = [{ quantity: 3, variantId: GONE }];

    expect(textsOf(refused("sale.confirm", { items }))).toEqual([
      "3 × produto que não está mais neste aparelho",
    ]);
  });

  it("keep two lines of the same variant apart, each with its own key", () => {
    const items = [
      { quantity: 1, variantId: MUG },
      { quantity: 1, variantId: MUG },
    ];
    const { items: cards } = buildAttention({
      blockedBy: null,
      commands: [refused("sale.confirm", { items })],
    } as never);

    const lines = saleLineTexts(cards, NAMES).get(SALE) ?? [];

    expect(lines.map((line) => line.text)).toEqual([
      "1 × Caneca",
      "1 × Caneca",
    ]);
    expect(new Set(lines.map((line) => line.key)).size).toBe(2);
  });

  it.each([
    ["no items", {}],
    ["an empty list", { items: [] }],
    ["a line that cannot be read", { items: [{ quantity: 1 }] }],
    [
      "one readable line and one that is not",
      { items: [{ quantity: 1, variantId: MUG }, null] },
    ],
  ])("are not listed at all when the sale has %s", (_name, payload) => {
    expect(textsOf(refused("sale.confirm", payload))).toBeUndefined();
  });

  it.each(["customer.create", "product.create", "stock.receive"])(
    "are listed for a sale only, never for %s",
    (type) => {
      const items = [{ quantity: 1, variantId: MUG }];

      expect(textsOf(refused(type, { items }))).toBeUndefined();
    }
  );
});
