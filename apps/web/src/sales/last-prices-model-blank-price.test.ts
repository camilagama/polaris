import { describe, expect, it } from "vitest";
import { withSuggestedPrices } from "./last-prices-model";

/** A price field with only spaces in it counts as not typed yet. The prices are written by hand. */
describe("the suggested prices on a line", () => {
  it("fill a charged price that holds only spaces and keep one that was typed", () => {
    const suggestion = { chargedUnitPrice: "9,00", listedUnitPrice: "12,00" };

    const blankCharged = withSuggestedPrices(
      { chargedUnitPrice: "   ", listedUnitPrice: "10,00" },
      suggestion
    );

    expect(blankCharged.chargedUnitPrice).toBe("9,00");
    expect(blankCharged.listedUnitPrice).toBe("10,00");
  });
});
