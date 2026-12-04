import { describe, expect, it } from "vitest";
import {
  calculateSaleAdjustments,
  InvalidSaleAdjustmentError,
} from "./sale-adjustments";
import {
  InvalidSaleCancellationError,
  normalizeCancelSaleCommand,
} from "./sale-cancellation";

const items = [{ chargedUnitPrice: "10.00", quantity: 1 }];

describe("a null where a command or an adjustment is expected", () => {
  it("refuses a null adjustment", () => {
    expect(() =>
      calculateSaleAdjustments({ adjustments: [null as never], items })
    ).toThrow(InvalidSaleAdjustmentError);
  });

  it("refuses an adjustment whose value is null", () => {
    expect(() =>
      calculateSaleAdjustments({
        adjustments: [{ kind: "discount", value: null as never }],
        items,
      })
    ).toThrow(InvalidSaleAdjustmentError);
  });

  it("refuses a null command to cancel a sale", () => {
    expect(() => normalizeCancelSaleCommand(null as never)).toThrow(
      InvalidSaleCancellationError
    );
  });
});
