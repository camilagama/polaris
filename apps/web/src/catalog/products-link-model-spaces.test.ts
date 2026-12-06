import { describe, expect, it } from "vitest";
import { readProductsLink, stockProductHref } from "./products-link-model";

/** Spaces around what a link carries. The ids and names are written by hand. */
const PRODUCT = "0199c2d0-0000-7000-8000-0000000000b1";

describe("a link to a product with spaces around its id", () => {
  it("opens the product", () => {
    expect(readProductsLink(`?produto=%20${PRODUCT}%20`)).toEqual({
      kind: "product",
      productId: PRODUCT,
      variantId: null,
    });
  });
});

describe("the link to the stock of a product", () => {
  it("searches the name without the spaces around it", () => {
    expect(stockProductHref("  Vela aromática  ", false)).toBe(
      "/inventory?busca=Vela+arom%C3%A1tica"
    );
  });
});
