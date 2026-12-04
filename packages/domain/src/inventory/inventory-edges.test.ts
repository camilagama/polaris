import { describe, expect, it } from "vitest";
import {
  InsufficientStockError,
  MAX_INVENTORY_QUANTITY,
  projectInventoryCount,
  projectInventoryQuantity,
  validateStockMovementType,
} from "./inventory";

describe("the edges of the stock balance", () => {
  it.each([
    ["receipt", 1],
    ["write_off", -1],
    ["sale", -1],
    ["sale_cancellation", 1],
    ["sale_return", 1],
  ] as const)("takes a %s of exactly one unit", (movementType, delta) => {
    expect(() => validateStockMovementType(movementType, delta)).not.toThrow();
  });

  it("lets a balance land exactly on the maximum", () => {
    expect(projectInventoryQuantity(0, MAX_INVENTORY_QUANTITY)).toBe(
      MAX_INVENTORY_QUANTITY
    );
    expect(projectInventoryQuantity(MAX_INVENTORY_QUANTITY - 1, 1)).toBe(
      MAX_INVENTORY_QUANTITY
    );
  });

  it("calls a delta of the lowest PostgreSQL integer insufficient stock", () => {
    expect(() =>
      projectInventoryQuantity(MAX_INVENTORY_QUANTITY, -2_147_483_648)
    ).toThrow(InsufficientStockError);
  });

  it("counts from the maximum balance and up to the maximum", () => {
    expect(projectInventoryCount(MAX_INVENTORY_QUANTITY, 0)).toEqual({
      quantity: 0,
      quantityDelta: -MAX_INVENTORY_QUANTITY,
    });
    expect(projectInventoryCount(0, MAX_INVENTORY_QUANTITY)).toEqual({
      quantity: MAX_INVENTORY_QUANTITY,
      quantityDelta: MAX_INVENTORY_QUANTITY,
    });
  });
});
