import { describe, expect, it } from "vitest";
import { MAX_INVENTORY_QUANTITY } from "./inventory";
import {
  InvalidInventoryCountInputError,
  normalizeInventoryCountInput,
} from "./inventory-count";

const validInput = {
  commandId: "0199c2d0-0000-7000-8000-000000000003",
  commandVersion: 1,
  expectedVersion: 0,
  occurredOn: "2026-10-09",
  physicalQuantity: 3,
  variantId: "0199c2d0-0000-7000-8000-000000000002",
};

describe("inventoryCount limits", () => {
  it("accepts a physical count of exactly the maximum quantity", () => {
    expect(
      normalizeInventoryCountInput({
        ...validInput,
        physicalQuantity: MAX_INVENTORY_QUANTITY,
      }).physicalQuantity
    ).toBe(2_147_483_647);
  });

  it("accepts an expected version of exactly the maximum", () => {
    expect(
      normalizeInventoryCountInput({
        ...validInput,
        expectedVersion: MAX_INVENTORY_QUANTITY,
      }).expectedVersion
    ).toBe(2_147_483_647);
  });

  it("rejects an expected version above the maximum", () => {
    expect(() =>
      normalizeInventoryCountInput({
        ...validInput,
        expectedVersion: MAX_INVENTORY_QUANTITY + 1,
      })
    ).toThrow(InvalidInventoryCountInputError);
  });
});
