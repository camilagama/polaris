import { describe, expect, it } from "vitest";
import { normalizeOpeningStockInput } from "./opening-stock";
import { InvalidReceiveStockInputError } from "./receive-stock";

const base = {
  commandId: "0199C2D0-0000-7000-8000-0000000000A1",
  occurredOn: "2026-10-24",
  quantity: 3,
  unitCost: "12.5" as string | null,
  variantId: "0199C2D0-0000-7000-8000-0000000000B2",
};

describe("the opening stock identifies the variant in lowercase", () => {
  it("lowercases the variant id when the cost is known", () => {
    expect(normalizeOpeningStockInput(base).variantId).toBe(
      "0199c2d0-0000-7000-8000-0000000000b2"
    );
  });

  it("lowercases the variant id when the cost is unknown", () => {
    expect(
      normalizeOpeningStockInput({ ...base, unitCost: null }).variantId
    ).toBe("0199c2d0-0000-7000-8000-0000000000b2");
  });
});

describe("a fractional or infinite opening quantity is invalid, not over the limit", () => {
  it.each([2_147_483_647.5, 4_000_000_000.5, Number.POSITIVE_INFINITY])(
    "refuses %s as invalid input",
    (quantity) => {
      for (const unitCost of ["12.5", null]) {
        expect(() =>
          normalizeOpeningStockInput({ ...base, quantity, unitCost })
        ).toThrow(InvalidReceiveStockInputError);
      }
    }
  );
});
