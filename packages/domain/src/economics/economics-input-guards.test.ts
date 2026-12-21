import { describe, expect, it } from "vitest";
import { dailyEconomics, dailySales } from "./period-series";
import {
  InvalidSaleFactError,
  periodResult,
  type SaleFact,
  saleEconomics,
  saleItemEconomics,
} from "./sale-economics";

const sale = (overrides: Partial<SaleFact> = {}): SaleFact => ({
  adjustments: [],
  anticipationFee: "0.00",
  cancelled: false,
  items: [
    {
      chargedUnitPrice: "100.00",
      position: 0,
      quantity: 2,
      unitCost: "40.00",
    },
  ],
  linkedExpenses: [],
  occurredOn: "2026-10-01",
  processingFee: "0.00",
  returnLines: [],
  ...overrides,
});

describe("the economics passed ready must line up with the sales", () => {
  const facts = [sale()];
  const one = facts.map(saleEconomics);
  const tooMany = [...one, ...one];

  it("periodResult refuses more economics than sales instead of adding the extra one", () => {
    expect(() => periodResult(facts, [], tooMany)).toThrow(
      InvalidSaleFactError
    );
  });

  it("dailySales refuses more economics than sales", () => {
    expect(() =>
      dailySales(facts, "2026-10-01", "2026-10-01", tooMany)
    ).toThrow(InvalidSaleFactError);
  });

  it("dailyEconomics refuses more economics than sales", () => {
    expect(() =>
      dailyEconomics(facts, [], "2026-10-01", "2026-10-01", tooMany)
    ).toThrow(InvalidSaleFactError);
  });
});

describe("a returned quantity that is not a whole number", () => {
  const fractional = sale({
    returnLines: [
      { itemPosition: 0, restockedQuantity: 0, returnedQuantity: 1.5 },
    ],
  });

  it("is an invalid sale fact in saleEconomics", () => {
    expect(() => saleEconomics(fractional)).toThrow(InvalidSaleFactError);
  });

  it("is an invalid sale fact in saleItemEconomics", () => {
    expect(() => saleItemEconomics(fractional)).toThrow(InvalidSaleFactError);
  });
});
