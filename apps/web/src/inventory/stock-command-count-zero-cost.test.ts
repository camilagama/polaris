import { describe, expect, it } from "vitest";
import {
  editStockField,
  startStockCommand,
  stockSummary,
  validateStockDraft,
} from "./stock-command-model";
import type { StockTarget } from "./stock-target";

const unknownCostTarget: StockTarget = {
  archived: false,
  movingAverageCost: null,
  productName: "Camiseta Polaris",
  quantity: 5,
  variantId: "0199c2d0-0000-7000-8000-000000000002",
  variantText: "Azul / M",
  version: 3,
};

function summaryOf(physicalQuantity: string) {
  let state = startStockCommand("count", unknownCostTarget, "2026-10-13");
  state = editStockField(state, "physicalQuantity", physicalQuantity);
  const { body, issues } = validateStockDraft(
    state.draft,
    state.target,
    state.today
  );
  expect(issues).toEqual([]);
  if (!body) {
    throw new Error("expected a valid body");
  }
  return stockSummary(body, unknownCostTarget).map((line) => line.label);
}

describe("the count summary of a variant whose cost is still unknown", () => {
  it("says the cost stays unknown when something was counted", () => {
    expect(summaryOf("1")).toContain("Custo");
  });

  it("says nothing about the cost when nothing was counted: there is no stock to have a cost", () => {
    expect(summaryOf("0")).not.toContain("Custo");
    expect(summaryOf("0")).toContain("Quantidade contada");
  });
});
