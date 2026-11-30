import type {
  LocalInventoryReadModel,
  LocalProductReadModel,
  LocalVariantReadModel,
} from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  filterLocalStockEntries,
  localStockEntries,
} from "./local-stock-entries";

const AT = "2026-10-14T12:00:00.000Z";
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

const product = (n: number, name: string): LocalProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  deletedAt: null,
  description: null,
  id: uuid(n),
  name,
  updatedAt: AT,
  version: 1,
});
const variant = (n: number, productN: number): LocalVariantReadModel => ({
  id: uuid(n),
  isDefault: true,
  listPrice: "50.00",
  position: null,
  productId: uuid(productN),
  sku: null,
  values: [],
});
const stock = (n: number, quantity: number): LocalInventoryReadModel => ({
  productId: uuid(n),
  quantity,
  updatedAt: AT,
  variantId: uuid(n),
  version: 1,
});

const threeEntries = () =>
  localStockEntries({
    commands: [],
    inventory: [stock(1, 5), stock(2, 3), stock(3, 1)],
    products: [product(1, "Camiseta"), product(2, "Calça"), product(3, "Boné")],
    variants: [variant(1, 1), variant(2, 2), variant(3, 3)],
  });

describe("local stock entries: the limit and the 'more' flag", () => {
  it("has no 'more' when the limit equals the number of matches", () => {
    const found = filterLocalStockEntries(threeEntries(), {
      limit: 3,
      productStatus: "active",
    });
    expect(found.entries).toHaveLength(3);
    expect(found.more).toBe(false);
  });

  it("has 'more' when one match is left beyond the limit", () => {
    const found = filterLocalStockEntries(threeEntries(), {
      limit: 2,
      productStatus: "active",
    });
    expect(found.entries).toHaveLength(2);
    expect(found.more).toBe(true);
  });

  it("returns every match and no 'more' without a limit", () => {
    const found = filterLocalStockEntries(threeEntries(), {
      productStatus: "active",
    });
    expect(found.entries).toHaveLength(3);
    expect(found.more).toBe(false);
  });
});
