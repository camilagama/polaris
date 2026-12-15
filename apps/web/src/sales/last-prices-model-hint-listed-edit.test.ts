import { describe, expect, it } from "vitest";
import { mergeLastPrices, suggestionHint } from "./last-prices-model";

const blue = "0199c2d0-0000-7000-8000-000000000002";

describe("the hint under the price fields of a sale line", () => {
  const prices = mergeLastPrices(
    {},
    [{ chargedUnitPrice: "49.90", listedUnitPrice: "59.90", variantId: blue }],
    "2026-10-13"
  );
  const suggested = {
    chargedUnitPrice: "49,90",
    listedUnitPrice: "59,90",
    variantId: blue,
  };

  it("shows while both prices are still the suggested ones", () => {
    expect(suggestionHint(prices, suggested)).toContain("13/10/2026");
  });

  it("goes away when only the list price was edited", () => {
    expect(
      suggestionHint(prices, { ...suggested, listedUnitPrice: "62,00" })
    ).toBeNull();
    expect(
      suggestionHint(prices, { ...suggested, listedUnitPrice: "" })
    ).toBeNull();
  });

  it("goes away when only the charged price was edited", () => {
    expect(
      suggestionHint(prices, { ...suggested, chargedUnitPrice: "45,00" })
    ).toBeNull();
  });

  it("goes away when both prices were edited", () => {
    expect(
      suggestionHint(prices, {
        ...suggested,
        chargedUnitPrice: "45,00",
        listedUnitPrice: "62,00",
      })
    ).toBeNull();
  });
});
