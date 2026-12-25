import { MAX_INVENTORY_QUANTITY } from "@polaris/domain/inventory/inventory";
import { describe, expect, it } from "vitest";
import {
  editStockField,
  startStockCommand,
  stockSummary,
  validateStockDraft,
} from "./stock-command-model";
import type { StockTarget } from "./stock-target";

const TOTAL = "Total da entrada";

const target: StockTarget = {
  archived: false,
  movingAverageCost: "10.000000",
  productName: "Camiseta Polaris",
  quantity: 0,
  variantId: "0199c2d0-0000-7000-8000-000000000002",
  variantText: "Azul / M",
  version: 3,
};

function summaryOf(
  quantity: string,
  unitCost: string,
  from: StockTarget = target
) {
  let state = startStockCommand("receive", from, "2026-10-13");
  state = editStockField(state, "quantity", quantity);
  state = editStockField(state, "unitCost", unitCost);
  const { body, issues } = validateStockDraft(
    state.draft,
    state.target,
    state.today
  );
  expect(issues).toEqual([]);
  if (!body) {
    throw new Error("expected a valid body");
  }
  return stockSummary(body, from);
}

const totalOf = (lines: { label: string; value: string }[]) =>
  lines.find((line) => line.label === TOTAL)?.value;

describe("the total of a receipt in the review", () => {
  it("comes right after the unit cost, as the quantity times that cost", () => {
    const lines = summaryOf("10", "12,00");
    const labels = lines.map((line) => line.label);
    expect(labels[labels.indexOf("Custo unitário") + 1]).toBe(TOTAL);
    expect(totalOf(lines)).toBe("R$ 120,00");
  });

  it("adds up 3 units at R$ 0,10 to R$ 0,30, without a float", () => {
    expect(totalOf(summaryOf("3", "0,10"))).toBe("R$ 0,30");
  });

  it("multiplies before rounding to the centavo", () => {
    // 3 x 0,335 = 1,005: rounding the unit cost first would give 1,02
    expect(totalOf(summaryOf("3", "0,335"))).toBe("R$ 1,01");
  });

  it("stays exact with the maximum of units and a large cost", () => {
    // 2147483647 x 999999999999999999.99, far past what a float holds
    expect(
      totalOf(
        summaryOf(String(MAX_INVENTORY_QUANTITY), "999999999999999999,99")
      )
    ).toBe("R$ 2.147.483.646.999.999.999.978.525.163,53");
  });

  it("is R$ 0,00 for a receipt that cost nothing", () => {
    expect(totalOf(summaryOf("5", "0"))).toBe("R$ 0,00");
  });

  it("is left out for a single unit, which would repeat the unit cost", () => {
    expect(totalOf(summaryOf("1", "12,00"))).toBeUndefined();
    expect(totalOf(summaryOf("2", "12,00"))).toBe("R$ 24,00");
  });

  it("does not depend on the average cost being on the screen", () => {
    const lines = summaryOf("10", "12,00", {
      ...target,
      costUnavailable: true,
      movingAverageCost: null,
      quantity: 4,
    });
    expect(totalOf(lines)).toBe("R$ 120,00");
    expect(lines.map((line) => line.label)).not.toContain(
      "Custo médio previsto"
    );
  });
});
