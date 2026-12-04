import { describe, expect, it } from "vitest";
import { normalizeProductVariantConfiguration } from "./product";

describe("the options of a product variant, at the edges", () => {
  it("takes the three options at once: model, color and size", () => {
    expect(
      normalizeProductVariantConfiguration({
        options: [
          { name: "size", values: ["M"] },
          { name: "model", values: ["Slim"] },
          { name: "color", values: ["Azul"] },
        ],
        variants: [{ values: { color: "Azul", model: "Slim", size: "M" } }],
      })
    ).toEqual({
      options: [
        { name: "size", values: ["M"] },
        { name: "model", values: ["Slim"] },
        { name: "color", values: ["Azul"] },
      ],
      variants: [{ values: { color: "Azul", model: "Slim", size: "M" } }],
    });
  });
});
