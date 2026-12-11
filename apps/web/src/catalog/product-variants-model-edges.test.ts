import type { ProductVariantOptionName } from "@polaris/contracts";
import { MAX_PRODUCT_VARIANTS } from "@polaris/domain/catalog/product";
import { describe, expect, it } from "vitest";
import { MAX_VARIANTS, validateVariantDrafts } from "./product-variants-model";

const sizes = Array.from({ length: MAX_VARIANTS }, (_, index) => `T${index}`);
const rows = sizes.map((size) => ({ values: { size } }));
const noValues: Record<ProductVariantOptionName, string[]> = {
  color: [],
  model: [],
  size: [],
};

describe("the edges of the variants panel", () => {
  it("saves exactly the maximum number of combinations without a blocker", () => {
    expect(MAX_VARIANTS).toBe(50);
    const result = validateVariantDrafts(
      ["size"],
      { ...noValues, size: sizes },
      rows
    );
    expect(result.canSubmit).toBe(true);
    expect(result.saveBlocker).toBeNull();
  });

  it("takes the ceiling of the panel from the domain, the same one the server enforces", () => {
    expect(MAX_VARIANTS).toBe(MAX_PRODUCT_VARIANTS);
  });

  it("does not let a draft without any option be saved", () => {
    const result = validateVariantDrafts([], noValues, [{ values: {} }]);
    expect(result.canSubmit).toBe(false);
    expect(result.saveBlocker).toBe("no_options");
  });
});
