import { describe, expect, it } from "vitest";
import {
  InventoryQuantityLimitError,
  MAX_INVENTORY_QUANTITY,
} from "./inventory";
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

describe("writeOffStock quantity above the maximum", () => {
  it("rejects a write-off one unit above the maximum quantity", () => {
    expect(() =>
      normalizeWriteOffStockInput({
        ...validInput,
        quantity: MAX_INVENTORY_QUANTITY + 1,
      })
    ).toThrow(InventoryQuantityLimitError);
  });
});
