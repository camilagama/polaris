import { describe, expect, it } from "vitest";
import { normalizeReceiveStockInput } from "./receive-stock";

const variantId = "0199c2d0-0000-7000-8000-000000000002";
const commandId = "0199c2d0-0000-7000-8000-000000000003";

describe("receiveStock quantity limits", () => {
  it("accepts a receipt of exactly one unit", () => {
    expect(
      normalizeReceiveStockInput({
        commandId,
        commandVersion: 1,
        occurredOn: "2026-10-09",
        quantity: 1,
        unitCost: "12.34",
        variantId,
      }).quantity
    ).toBe(1);
  });
});
