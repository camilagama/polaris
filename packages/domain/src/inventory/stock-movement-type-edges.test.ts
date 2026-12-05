import { describe, expect, it } from "vitest";
import { isStockMovementType, STOCK_MOVEMENT_TYPES } from "./inventory";

describe("the types a stock movement can have", () => {
  it("knows each of its six types", () => {
    expect([...STOCK_MOVEMENT_TYPES]).toEqual([
      "receipt",
      "write_off",
      "inventory_count",
      "sale",
      "sale_cancellation",
      "sale_return",
    ]);
    for (const type of STOCK_MOVEMENT_TYPES) {
      expect(isStockMovementType(type)).toBe(true);
    }
  });

  it("does not know a type that is not one of them", () => {
    for (const value of ["", "refund", "Sale", " sale", "sale_returns"]) {
      expect(isStockMovementType(value)).toBe(false);
    }
  });
});
