import { describe, expect, it } from "vitest";
import { MAX_INVENTORY_QUANTITY } from "./inventory";
import { normalizeWriteOffStockInput } from "./write-off-stock";

const variantId = "0199c2d0-0000-7000-8000-000000000002";
const commandId = "0199c2d0-0000-7000-8000-000000000003";

const validInput = {
  commandId,
  commandVersion: 1,
  occurredOn: "2026-10-09",
  reasonCode: "damaged",
  variantId,
};

describe("writeOffStock quantity limits", () => {
  it("accepts a write-off of exactly one unit", () => {
    expect(normalizeWriteOffStockInput({ ...validInput, quantity: 1 })).toEqual(
      {
        commandId,
        commandVersion: 1,
        occurredOn: "2026-10-09",
        quantity: 1,
        reasonCode: "damaged",
        reasonNote: null,
        variantId,
      }
    );
  });

  it("accepts a write-off of exactly the maximum quantity", () => {
    expect(MAX_INVENTORY_QUANTITY).toBe(2_147_483_647);
    expect(
      normalizeWriteOffStockInput({
        ...validInput,
        quantity: MAX_INVENTORY_QUANTITY,
      }).quantity
    ).toBe(2_147_483_647);
  });
});
