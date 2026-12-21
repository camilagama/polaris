import { describe, expect, it } from "vitest";
import { pricesForVariantChange } from "./last-prices-model";

describe("a variant swap on a line whose list price was cleared", () => {
  it("does not carry the old variant's suggested charged price to a variant that has none", () => {
    expect(
      pricesForVariantChange(
        { chargedUnitPrice: "49,90", listedUnitPrice: "" },
        { chargedUnitPrice: "49,90", listedUnitPrice: "59,90" },
        null
      )
    ).toEqual({ chargedUnitPrice: "", keptTyped: false, listedUnitPrice: "" });
  });

  it("follows the new variant when the charged price is still the suggested one", () => {
    expect(
      pricesForVariantChange(
        { chargedUnitPrice: "49,90", listedUnitPrice: "" },
        { chargedUnitPrice: "49,90", listedUnitPrice: "59,90" },
        { chargedUnitPrice: "11,00", listedUnitPrice: "12,50" }
      )
    ).toEqual({
      chargedUnitPrice: "11,00",
      keptTyped: false,
      listedUnitPrice: "12,50",
    });
  });
});
