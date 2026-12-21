import { describe, expect, it } from "vitest";
import {
  type SaleFact,
  saleEconomics,
  saleItemEconomics,
} from "./sale-economics";

const saleWithPartialReturn = (): SaleFact => ({
  adjustments: [{ amount: "0.01", kind: "discount" }],
  anticipationFee: "0.00",
  cancelled: false,
  items: [
    {
      chargedUnitPrice: "5.00",
      position: 0,
      quantity: 2,
      unitCost: null,
    },
  ],
  linkedExpenses: [],
  processingFee: "0.00",
  returnLines: [{ itemPosition: 0, restockedQuantity: 0, returnedQuantity: 1 }],
});

describe("the discount share of a partial return", () => {
  it("rounds half-up to the cent: one cent of discount on two units takes the whole cent of discount off what the returned unit gives back", () => {
    const economics = saleEconomics(saleWithPartialReturn());

    expect(economics.returns).toBe("4.99");
    expect(economics.netSales).toBe("5.00");
    expect(economics.unitsSold).toBe(1);
  });

  it("gives the same net sales per item as the sale", () => {
    const [item] = saleItemEconomics(saleWithPartialReturn());

    expect(item?.netSales.toString()).toBe("5.00");
    expect(item?.unitsSold).toBe(1);
  });
});
