import { describe, expect, it } from "vitest";
import type { ImportReadyRow } from "../product-import-rows";
import { hasOpeningStock } from "./import-model";

/**
 * Whether the preview explains the opening stock ("O estoque informado é de
 * abertura…"): it must, as soon as one row sent carries a quantity, not only
 * when all of them do. The values are written by hand.
 */
const SOURCE = {
  category: "",
  description: "",
  listPrice: "",
  name: "",
  quantity: "",
  unitCost: "",
};

function row(
  rowNumber: number,
  initialStock: ImportReadyRow["initialStock"]
): ImportReadyRow {
  return {
    categoryId: null,
    description: null,
    initialStock,
    listPrice: null,
    name: `Produto ${rowNumber}`,
    rowNumber,
    source: SOURCE,
  };
}

const withStock = (rowNumber: number) =>
  row(rowNumber, { quantity: 3, unitCost: null });
const withoutStock = (rowNumber: number) => row(rowNumber, null);

describe("the opening stock note of the import preview", () => {
  it("is not shown when no row has a quantity, or there is no row", () => {
    expect(hasOpeningStock([])).toBe(false);
    expect(hasOpeningStock([withoutStock(2), withoutStock(3)])).toBe(false);
  });

  it("is shown when every row has a quantity", () => {
    expect(hasOpeningStock([withStock(2), withStock(3)])).toBe(true);
  });

  it("is shown when only some rows have a quantity, wherever they are", () => {
    expect(hasOpeningStock([withStock(2), withoutStock(3)])).toBe(true);
    expect(hasOpeningStock([withoutStock(2), withStock(3)])).toBe(true);
    expect(
      hasOpeningStock([withoutStock(2), withStock(3), withoutStock(4)])
    ).toBe(true);
  });
});
