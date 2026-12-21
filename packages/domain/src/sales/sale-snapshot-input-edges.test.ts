import { describe, expect, it } from "vitest";
import {
  InvalidSaleSnapshotError,
  normalizeBrlAmount,
  normalizeConfirmedSaleSnapshot,
  type SaleItemSnapshotInput,
} from "./sale";

const item: SaleItemSnapshotInput = {
  chargedUnitPrice: "10",
  listedUnitPrice: "10",
  productId: "0d7c2c5a-8f04-4f8d-89af-2d2f70ab5e38",
  productLabel: "Camiseta",
  quantity: 1,
  unitCost: null,
  variantId: "a34d3091-4ba8-49b0-9a40-e0ab8e0eb016",
};

describe("the input of a confirmed sale snapshot", () => {
  it("takes a price with blanks around it", () => {
    expect(normalizeBrlAmount("  10.5 ")).toBe("10.50");
  });

  it("refuses an item whose product is not an identifier", () => {
    expect(() =>
      normalizeConfirmedSaleSnapshot({
        items: [{ ...item, productId: "camiseta" }],
      })
    ).toThrow(InvalidSaleSnapshotError);
  });

  it("refuses an item whose variant is not an identifier", () => {
    expect(() =>
      normalizeConfirmedSaleSnapshot({
        items: [{ ...item, variantId: "azul" }],
      })
    ).toThrow(InvalidSaleSnapshotError);
  });

  it("snapshots the unit cost with its six places", () => {
    expect(
      normalizeConfirmedSaleSnapshot({
        items: [{ ...item, unitCost: " 1.5 " }],
      }).items[0]?.unitCost
    ).toBe("1.500000");
  });
});
