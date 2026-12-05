import { describe, expect, it } from "vitest";
import { unitsText, variantFullLabel, variantLabelText } from "./stock-target";

const azulM = [
  { optionValueName: "Azul" },
  { optionValueName: "M" },
] as Parameters<typeof variantLabelText>[0]["values"];

describe("variantLabelText", () => {
  it("joins the option values with a slash", () => {
    expect(variantLabelText({ isDefaultVariant: false, values: azulM })).toBe(
      "Azul / M"
    );
  });

  it("uses the values even on the default variant", () => {
    expect(variantLabelText({ isDefaultVariant: true, values: azulM })).toBe(
      "Azul / M"
    );
  });

  it("names the default variant when it has no values", () => {
    expect(variantLabelText({ isDefaultVariant: true, values: [] })).toBe(
      "Variante padrão"
    );
  });

  it("says there are no options on a non-default variant without values", () => {
    expect(variantLabelText({ isDefaultVariant: false, values: [] })).toBe(
      "Sem opções"
    );
  });
});

describe("variantFullLabel", () => {
  it("is only the product name for the default variant without values", () => {
    expect(
      variantFullLabel({
        isDefaultVariant: true,
        productName: "Camiseta",
        values: [],
      })
    ).toBe("Camiseta");
  });

  it("writes Product · Variant when the variant has values", () => {
    expect(
      variantFullLabel({
        isDefaultVariant: false,
        productName: "Camiseta",
        values: azulM,
      })
    ).toBe("Camiseta · Azul / M");
  });

  it("keeps the product and the values on a default variant that has values", () => {
    expect(
      variantFullLabel({
        isDefaultVariant: true,
        productName: "Camiseta",
        values: azulM,
      })
    ).toBe("Camiseta · Azul / M");
  });

  it("writes Product · Sem opções for a non-default variant without values", () => {
    expect(
      variantFullLabel({
        isDefaultVariant: false,
        productName: "Camiseta",
        values: [],
      })
    ).toBe("Camiseta · Sem opções");
  });
});

describe("unitsText", () => {
  it.each([
    [0, "0 unidades"],
    [1, "1 unidade"],
    [2, "2 unidades"],
    [1234, "1.234 unidades"],
  ])("writes %d as %s", (quantity, text) => {
    expect(unitsText(quantity)).toBe(text);
  });
});
