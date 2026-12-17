import { describe, expect, it } from "vitest";
import {
  DEFAULT_VARIANT_TEXT,
  variantValuesText,
} from "./default-variant-text";

describe("DEFAULT_VARIANT_TEXT", () => {
  it("is the name of the default variant, byte by byte", () => {
    expect(DEFAULT_VARIANT_TEXT).toBe("Variante padrão");
  });
});

describe("variantValuesText", () => {
  it("joins the option values with a slash", () => {
    expect(
      variantValuesText({
        values: [{ optionValueName: "Azul" }, { optionValueName: "M" }],
      })
    ).toBe("Azul / M");
  });

  it("writes one value alone", () => {
    expect(variantValuesText({ values: [{ optionValueName: "Azul" }] })).toBe(
      "Azul"
    );
  });

  it("falls back to the default variant's name when there are no values", () => {
    expect(variantValuesText({ values: [] })).toBe(DEFAULT_VARIANT_TEXT);
  });
});
