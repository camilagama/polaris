import { describe, expect, it } from "vitest";
import { MAX_INVENTORY_QUANTITY } from "../inventory/inventory";
import {
  InvalidSaleSnapshotError,
  MAX_SALE_MONEY_INTEGER_DIGITS,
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

describe("the edges of a confirmed sale snapshot", () => {
  it("takes a price of exactly 18 whole digits, and refuses one of 19", () => {
    expect(MAX_SALE_MONEY_INTEGER_DIGITS).toBe(18);
    expect(normalizeBrlAmount("999999999999999999")).toBe(
      "999999999999999999.00"
    );
    expect(() => normalizeBrlAmount("1000000000000000000")).toThrow(
      InvalidSaleSnapshotError
    );
  });

  it("does not count the leading zeros of a price", () => {
    expect(normalizeBrlAmount("0000000000000000000012.5")).toBe("12.50");
  });

  it("takes exactly the maximum quantity of an item, and refuses one more", () => {
    expect(
      normalizeConfirmedSaleSnapshot({
        items: [{ ...item, quantity: MAX_INVENTORY_QUANTITY }],
      }).items[0]?.quantity
    ).toBe(2_147_483_647);
    expect(() =>
      normalizeConfirmedSaleSnapshot({
        items: [{ ...item, quantity: MAX_INVENTORY_QUANTITY + 1 }],
      })
    ).toThrow(InvalidSaleSnapshotError);
  });
});
