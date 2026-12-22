import type { ProductCreationRecord } from "@polaris/db/product-repository";
import { ProductIdConflictError } from "@polaris/domain/catalog/product";
import { describe, expect, it } from "vitest";
import {
  type CreateProductWithOpeningStockDependencies,
  type CreateProductWithOpeningStockInput,
  createProductWithOpeningStock,
  ProductCreateConflictError,
} from "./create-product-with-opening-stock";

/** A creation sent again for a product that is already saved. */

const productId = "0199c2d0-0000-7000-8000-0000000000b1";
const variantId = "0199c2d0-0000-7000-8000-0000000000b2";
const identity = {
  capability: "product:create",
  organizationId: "org-1",
  role: "owner",
  userId: "user-1",
};

const stored = {
  opening: { quantity: 5, unitCost: "12.500000" },
  product: {
    categoryId: null,
    description: "Algodão",
    id: productId,
    name: "Camiseta",
    version: 1,
  },
  variant: { id: variantId, listPrice: null, sku: "CAM-1" },
} as unknown as ProductCreationRecord;

const first: CreateProductWithOpeningStockInput = {
  description: "Algodão",
  initialStock: {
    commandId: "0199c2d0-0000-7000-8000-0000000000a1",
    occurredOn: "2026-10-24",
    quantity: 5,
    unitCost: "12.50",
  },
  name: "Camiseta",
  productId,
  sku: "CAM-1",
  variantId,
};

const dependencies = {
  createProduct: () => Promise.reject(new ProductIdConflictError()),
  readProductCreation: () => Promise.resolve(stored),
} as unknown as CreateProductWithOpeningStockDependencies;

const send = (input: CreateProductWithOpeningStockInput) =>
  createProductWithOpeningStock({} as never, identity, input, dependencies);

describe("the retry of a saved product", () => {
  it("answers with the quantity of the opening stock of the first try", async () => {
    await expect(send(first)).resolves.toMatchObject({
      initialQuantity: 5,
      repeated: true,
    });
  });

  it("is still a retry when the SKU comes with the spaces the person typed", async () => {
    await expect(send({ ...first, sku: "  CAM-1 " })).resolves.toMatchObject({
      repeated: true,
    });
  });

  it.each([
    ["description", { description: "Linho" }],
    ["SKU", { sku: "CAM-2" }],
  ])(
    "is a conflict, never a silent success, with another %s",
    async (_field, change) => {
      await expect(send({ ...first, ...change })).rejects.toBeInstanceOf(
        ProductCreateConflictError
      );
    }
  );
});
