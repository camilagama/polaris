import { describe, expect, it } from "vitest";
import {
  type SaleFact,
  saleEconomics,
  saleItemEconomics,
} from "./sale-economics";

/**
 * Which item of a sale takes the cent of a discount that does not divide evenly: the one with the largest remainder,
 * and the one in the lowest position when the remainders are the same, whatever order the items come in. The sales are
 * written by hand.
 */
const item = (position: number, price: string) => ({
  chargedUnitPrice: price,
  position,
  quantity: 1,
  unitCost: null,
});

const sale = (items: SaleFact["items"]): SaleFact => ({
  adjustments: [{ amount: "0.01", kind: "discount" }],
  anticipationFee: "0.00",
  cancelled: false,
  items,
  linkedExpenses: [],
  processingFee: "0.00",
  returnLines: [],
});

function netCentsByPosition(facts: SaleFact): Record<number, bigint> {
  return Object.fromEntries(
    saleItemEconomics(facts).map((line) => [
      line.position,
      line.netSales.minorUnits,
    ])
  );
}

describe("the cent of a discount that does not divide evenly", () => {
  it("goes to the item with the largest remainder, not to the first one", () => {
    const facts = sale([item(0, "1.00"), item(1, "1.00"), item(2, "3.00")]);

    expect(netCentsByPosition(facts)).toEqual({ 0: 100n, 1: 100n, 2: 299n });
    expect(saleEconomics(facts).discounts).toBe("0.01");
  });

  it("goes to the lowest position when the remainders are the same, in whatever order the items come", () => {
    const facts = sale([item(1, "1.00"), item(0, "1.00")]);

    expect(netCentsByPosition(facts)).toEqual({ 0: 99n, 1: 100n });
  });
});
