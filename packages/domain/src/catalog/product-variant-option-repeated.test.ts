import { describe, expect, it } from "vitest";
import {
  normalizeProductVariantConfiguration,
  ProductVariantConfigurationError,
} from "./product";

describe("the same option named twice in a product's variants", () => {
  it("rejects the same option listed twice with the same values", () => {
    expect(() =>
      normalizeProductVariantConfiguration({
        options: [
          { name: "color", values: ["Azul"] },
          { name: "color", values: ["Azul"] },
        ],
        variants: [{ values: { color: "Azul" } }],
      })
    ).toThrow(ProductVariantConfigurationError);
  });

  it("rejects the same option listed twice even when the variants use only the values of the second", () => {
    expect(() =>
      normalizeProductVariantConfiguration({
        options: [
          { name: "size", values: ["P"] },
          { name: "size", values: ["M"] },
        ],
        variants: [{ values: { size: "M" } }],
      })
    ).toThrow(ProductVariantConfigurationError);
  });
});
