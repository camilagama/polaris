import { describe, expect, it } from "vitest";
import {
  calculateSaleAdjustments,
  InvalidSaleAdjustmentError,
} from "./sale-adjustments";

const items = [{ chargedUnitPrice: "10.00", quantity: 1 }];

describe("calculating adjustments over input that is not shaped as asked", () => {
  it("refuses a null input", () => {
    expect(() => calculateSaleAdjustments(null as never)).toThrow(
      InvalidSaleAdjustmentError
    );
  });

  it("refuses adjustments that are not a list", () => {
    expect(() =>
      calculateSaleAdjustments({ adjustments: undefined as never, items })
    ).toThrow(InvalidSaleAdjustmentError);
  });

  it("refuses a null item", () => {
    expect(() =>
      calculateSaleAdjustments({ adjustments: [], items: [null as never] })
    ).toThrow(InvalidSaleAdjustmentError);
  });
});
