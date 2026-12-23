import { describe, expect, it, vi } from "vitest";
import { InvalidSyncPayloadError } from "../push";
import { createProductCreateHandler } from "./product-create";

const categoryId = "0199c2d0-0000-7000-8000-0000000000b3";
const minimal = {
  name: "Camiseta",
  productId: "0199c2d0-0000-7000-8000-0000000000b1",
  variantId: "0199c2d0-0000-7000-8000-0000000000b2",
};
const handler = createProductCreateHandler({
  createProduct: vi.fn() as never,
  inventoryCount: vi.fn() as never,
  receiveStock: vi.fn() as never,
});

describe("product.create with a category ID between spaces", () => {
  it("takes the same ID without the spaces", () => {
    expect(handler.parse({ ...minimal, categoryId })).toMatchObject({
      categoryId,
    });
  });

  it.each([
    ["a space before it", ` ${categoryId}`],
    ["a space after it", `${categoryId} `],
  ])("refuses the ID with %s, and does not trim it", (_name, value) => {
    expect(() => handler.parse({ ...minimal, categoryId: value })).toThrow(
      InvalidSyncPayloadError
    );
  });
});
