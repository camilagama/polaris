import type {
  ExpenseCategoryReadModel,
  ExpenseCategoryTotalReadModel,
} from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { categoryShareRows } from "./expense-model";

/**
 * "Por categoria" of the expense screen: the amount written beside each line, and which line comes first when two
 * categories have spent exactly the same. The categories and the amounts are written by hand.
 */
function category(id: string, name: string): ExpenseCategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    groupKey: "other",
    id,
    name,
    organizationId: "org",
    status: "active",
    systemKey: null,
    updatedAt: "2026-10-01T00:00:00.000Z",
    version: 1,
  };
}

const FRETE = "0199c2d0-0000-7000-8000-00000000c001";
const ALUGUEL = "0199c2d0-0000-7000-8000-00000000c002";
const SOFTWARE = "0199c2d0-0000-7000-8000-00000000c003";
const CATEGORIES = [
  category(FRETE, "Frete"),
  category(ALUGUEL, "Aluguel"),
  category(SOFTWARE, "Software"),
];

function total(
  categoryId: string,
  amount: string
): ExpenseCategoryTotalReadModel {
  return { categoryId, count: 1, total: amount };
}

describe("the amount of a line of Por categoria", () => {
  it("keeps the zero before the cents of an amount under one real", () => {
    const rows = categoryShareRows(
      [total(ALUGUEL, "100.00"), total(FRETE, "0.05"), total(SOFTWARE, "0.99")],
      CATEGORIES,
      "101.04"
    );
    expect(rows?.map((row) => [row.name, row.amount])).toEqual([
      ["Aluguel", "100.00"],
      ["Software", "0.99"],
      ["Frete", "0.05"],
    ]);
  });
});

describe("two categories with the same total", () => {
  it("are listed by name, in alphabetical order, whatever order the server sent", () => {
    const rows = categoryShareRows(
      [
        total(SOFTWARE, "40.00"),
        total(FRETE, "40.00"),
        total(ALUGUEL, "40.00"),
      ],
      CATEGORIES,
      "120.00"
    );
    expect(rows?.map((row) => row.name)).toEqual([
      "Aluguel",
      "Frete",
      "Software",
    ]);
  });
});
