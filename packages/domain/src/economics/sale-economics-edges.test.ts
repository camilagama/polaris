import { describe, expect, it } from "vitest";
import {
  InvalidSaleFactError,
  type SaleFact,
  saleEconomics,
} from "./sale-economics";

const sale = (overrides: Partial<SaleFact> = {}): SaleFact => ({
  adjustments: [],
  anticipationFee: "0.00",
  cancelled: false,
  items: [
    { chargedUnitPrice: "10.00", position: 0, quantity: 3, unitCost: "4.00" },
  ],
  linkedExpenses: [],
  processingFee: "0.00",
  returnLines: [],
  ...overrides,
});

describe("the edges of the facts of a sale", () => {
  it("refuses a return line of zero units", () => {
    expect(() =>
      saleEconomics(
        sale({
          returnLines: [
            { itemPosition: 0, restockedQuantity: 0, returnedQuantity: 0 },
          ],
        })
      )
    ).toThrow(InvalidSaleFactError);
  });

  it("does not split a discount over items that are all free", () => {
    const result = saleEconomics(
      sale({
        adjustments: [{ amount: "5.00", kind: "discount" }],
        items: [
          {
            chargedUnitPrice: "0.00",
            position: 0,
            quantity: 2,
            unitCost: null,
          },
        ],
      })
    );
    expect(result.grossSales).toBe("0.00");
    expect(result.discounts).toBe("5.00");
  });
});
