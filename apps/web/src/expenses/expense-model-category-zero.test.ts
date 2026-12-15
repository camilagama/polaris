import type {
  ExpenseCategoryReadModel,
  ExpenseCategoryTotalReadModel,
} from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { categoryShareRows } from "./expense-model";

function category(index: number, name: string): ExpenseCategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    groupKey: "other",
    id: `0199c2d0-0000-7000-8000-00000000d${String(index).padStart(3, "0")}`,
    name,
    organizationId: "org",
    status: "active",
    systemKey: null,
    updatedAt: "2026-10-01T00:00:00.000Z",
    version: 1,
  };
}

const CATEGORIES = ["Aluguel", "Embalagem", "Frete"].map((name, index) =>
  category(index, name)
);

function totalsOf(...amounts: string[]): ExpenseCategoryTotalReadModel[] {
  return amounts.map((total, index) => ({
    categoryId: (CATEGORIES[index] as ExpenseCategoryReadModel).id,
    count: 1,
    total,
  }));
}

describe("categoryShareRows, a categoria sem valor no filtro", () => {
  it("shows no block when only one category has an amount; the one at 0,00 is not a second line", () => {
    expect(
      categoryShareRows(totalsOf("100.00", "0.00"), CATEGORIES, "100.00")
    ).toBeNull();
  });

  it("lists no line for a category at 0,00 next to two with an amount", () => {
    const rows = categoryShareRows(
      totalsOf("100.00", "0.00", "50.00"),
      CATEGORIES,
      "150.00"
    );
    expect(rows?.map((row) => [row.name, row.amount, row.percent])).toEqual([
      ["Aluguel", "100.00", 67],
      ["Frete", "50.00", 33],
    ]);
  });
});
