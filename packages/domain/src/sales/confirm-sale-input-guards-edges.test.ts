import { describe, expect, it } from "vitest";
import {
  type ConfirmSaleCommandInput,
  composeConfirmedSale,
  InvalidConfirmSaleCommandError,
  normalizeConfirmSaleCommand,
  SaleOccurredInFutureError,
} from "./confirm-sale";

const now = new Date("2026-10-14T12:00:00Z");
const variantId = "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a2f";

const command = (
  overrides: Partial<ConfirmSaleCommandInput> = {}
): ConfirmSaleCommandInput => ({
  adjustments: [],
  commandId: "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a11",
  commandVersion: 1,
  items: [
    {
      chargedUnitPrice: "10.00",
      listedUnitPrice: "10.00",
      quantity: 1,
      variantId,
    },
  ],
  occurredAt: "2026-10-13T15:30:00-03:00",
  payment: { anticipationRequested: false, method: "cash" },
  paymentProfile: null,
  ...overrides,
});

const resolved = (position: number) => ({
  position,
  productId: "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a31",
  productLabel: "Camiseta",
  unitCost: null,
});

describe("the clock skew a sale may be dated ahead, at five minutes", () => {
  const ahead = (ms: number) =>
    command({ occurredAt: new Date(now.getTime() + ms).toISOString() });

  it("refuses a sale dated one millisecond beyond five minutes", () => {
    expect(() =>
      normalizeConfirmSaleCommand(ahead(5 * 60 * 1000 + 1), now)
    ).toThrow(SaleOccurredInFutureError);
  });
});

describe("normalizing the item of a sale command", () => {
  it("lowercases the variant id", () => {
    const normalized = normalizeConfirmSaleCommand(
      command({
        items: [
          {
            chargedUnitPrice: "10.00",
            listedUnitPrice: "10.00",
            quantity: 1,
            variantId: variantId.toUpperCase(),
          },
        ],
      }),
      now
    );
    expect(normalized.items[0]?.variantId).toBe(variantId);
  });
});

describe("composing a confirmed sale from facts of the wrong count", () => {
  const priced = () => normalizeConfirmSaleCommand(command(), now);

  it("refuses more resolved items than the sale has", () => {
    expect(() =>
      composeConfirmedSale(priced(), [resolved(0), resolved(1)], null)
    ).toThrow(InvalidConfirmSaleCommandError);
  });

  it("refuses more profiles than the sale has payment parts", () => {
    expect(() =>
      composeConfirmedSale(priced(), [resolved(0)], [null, null])
    ).toThrow(InvalidConfirmSaleCommandError);
  });
});
