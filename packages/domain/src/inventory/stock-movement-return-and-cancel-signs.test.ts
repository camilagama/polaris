import { describe, expect, it } from "vitest";
import {
  InvalidStockMovementError,
  validateStockMovementType,
} from "./inventory";

describe("the sign of a stock movement that gives units back", () => {
  it.each([
    ["sale_cancellation", -1],
    ["sale_cancellation", -3],
    ["sale_return", -1],
    ["sale_return", -3],
  ] as const)(
    "refuses a %s that would take %i units out of the shelf",
    (movementType, delta) => {
      expect(() => validateStockMovementType(movementType, delta)).toThrow(
        InvalidStockMovementError
      );
    }
  );

  it.each([
    ["sale_cancellation", 5],
    ["sale_return", 5],
  ] as const)("takes a %s that puts %i units back", (movementType, delta) => {
    expect(() => validateStockMovementType(movementType, delta)).not.toThrow();
  });
});
