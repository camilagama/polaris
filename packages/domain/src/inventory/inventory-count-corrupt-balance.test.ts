import { describe, expect, it } from "vitest";
import {
  InvalidStockMovementError,
  MAX_INVENTORY_QUANTITY,
  projectInventoryCount,
  projectInventoryQuantity,
} from "./inventory";

describe("a stock count over a balance that cannot be real", () => {
  it.each([
    ["a negative balance", -1],
    ["a fractional balance", 1.5],
    ["a balance above the maximum", MAX_INVENTORY_QUANTITY + 1],
    ["a balance that is not a number", Number.NaN],
  ])("refuses the count over %s", (_label, currentQuantity) => {
    expect(() => projectInventoryCount(currentQuantity, 4)).toThrow(
      InvalidStockMovementError
    );
  });

  it("still counts over a balance of zero and over the maximum", () => {
    expect(projectInventoryCount(0, 4)).toEqual({
      quantity: 4,
      quantityDelta: 4,
    });
    expect(projectInventoryCount(MAX_INVENTORY_QUANTITY, 4)).toEqual({
      quantity: 4,
      quantityDelta: 4 - MAX_INVENTORY_QUANTITY,
    });
  });

  it("calls a movement below the lowest 32-bit integer invalid, not missing stock", () => {
    expect(() => projectInventoryQuantity(0, -2_147_483_649)).toThrow(
      InvalidStockMovementError
    );
  });
});
