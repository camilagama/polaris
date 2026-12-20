import { describe, expect, it } from "vitest";
import {
  InventoryQuantityLimitError,
  MAX_INVENTORY_QUANTITY,
} from "./inventory";
import { normalizeReceiveStockInput } from "./receive-stock";

const variantId = "0199c2d0-0000-7000-8000-000000000002";
const commandId = "0199c2d0-0000-7000-8000-000000000003";

describe("receiveStock quantity above the maximum", () => {
  it("rejects a receipt one unit above the maximum quantity", () => {
    expect(() =>
      normalizeReceiveStockInput({
        commandId,
        commandVersion: 1,
        occurredOn: "2026-10-09",
        quantity: MAX_INVENTORY_QUANTITY + 1,
        unitCost: "12.34",
        variantId,
      })
    ).toThrow(InventoryQuantityLimitError);
  });
});
