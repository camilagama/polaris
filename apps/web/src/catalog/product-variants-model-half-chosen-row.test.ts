import type { ProductVariantOptionName } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { validateVariantDrafts } from "./product-variants-model";

const values: Record<ProductVariantOptionName, string[]> = {
  color: ["Azul"],
  model: [],
  size: ["M", "G"],
};

describe("a list of variants with one good row and one that is not", () => {
  it.each([
    [
      "a value that is not one of the typed ones",
      { color: "Verde", size: "M" },
    ],
    ["a missing value", { color: "Azul" }],
  ])("cannot be saved when the second row has %s", (_label, broken) => {
    const result = validateVariantDrafts(["color", "size"], values, [
      { values: { color: "Azul", size: "G" } },
      { values: broken },
    ]);

    expect(result.canSubmit).toBe(false);
    expect(result.saveBlocker).toBe("incomplete");
  });
});
