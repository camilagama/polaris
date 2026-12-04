import { describe, expect, it } from "vitest";
import { normalizeOpeningStockInput } from "./opening-stock";

const base = {
  commandId: "0199C2D0-0000-7000-8000-0000000000A1",
  occurredOn: "2026-10-24",
  quantity: 1,
  unitCost: "12.5" as string | null,
  variantId: "0199c2d0-0000-7000-8000-0000000000b2",
};

describe("the opening stock of exactly one unit", () => {
  it("is taken with a cost and with an unknown cost", () => {
    expect(normalizeOpeningStockInput(base).quantity).toBe(1);
    expect(
      normalizeOpeningStockInput({ ...base, unitCost: null }).quantity
    ).toBe(1);
  });
});
