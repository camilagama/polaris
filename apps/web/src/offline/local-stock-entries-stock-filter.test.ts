import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { filterLocalStockEntries } from "./local-stock-entries";

/** The "with stock" filter of the stock list read from the device. The entries are written by hand. */
function entry(variantId: string, quantity: number) {
  return {
    isDefaultVariant: true,
    movingAverageCost: "10.000000",
    productName: "Vela aromática",
    productStatus: "active",
    quantity,
    sku: null,
    updatedAt: "2026-10-14T12:00:00.000Z",
    values: [],
    variantId,
    version: 1,
  } as unknown as InventoryBalanceEntryReadModel;
}

const ENTRIES = [entry("with-3", 3), entry("with-0", 0)];

describe("the stock filter of the list on the device", () => {
  it("keeps only the variants that have stock for «with stock»", () => {
    expect(
      filterLocalStockEntries(ENTRIES, {
        productStatus: "all",
        stock: "with_stock",
      }).entries.map((item) => item.variantId)
    ).toEqual(["with-3"]);
  });
});
