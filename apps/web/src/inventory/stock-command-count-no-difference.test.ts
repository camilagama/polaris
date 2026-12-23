import { describe, expect, it } from "vitest";
import {
  editStockField,
  startStockCommand,
  stockSucceeded,
  stockSummary,
  validateStockDraft,
} from "./stock-command-model";
import type { StockTarget } from "./stock-target";

const target: StockTarget = {
  archived: false,
  movingAverageCost: "10.000000",
  productName: "Camiseta Polaris",
  quantity: 5,
  variantId: "0199c2d0-0000-7000-8000-000000000002",
  variantText: "Azul / M",
  version: 3,
};

function countOfTheSameBalance() {
  return editStockField(
    startStockCommand("count", target, "2026-10-13"),
    "physicalQuantity",
    "5"
  );
}

describe("a count that finds the balance the system has", () => {
  it("is reviewed as no difference", () => {
    const state = countOfTheSameBalance();
    const { body } = validateStockDraft(state.draft, target, state.today);
    if (!body) {
      throw new Error("expected a valid body");
    }
    expect(stockSummary(body, target)).toContainEqual({
      label: "Diferença",
      value: "sem diferença",
    });
  });

  it("kept on the device, says no difference", () => {
    const done = stockSucceeded(
      countOfTheSameBalance(),
      {
        // a balance kept on the device never carries the cost
        balance: {
          movingAverageCost: null,
          quantity: 5,
          variantId: target.variantId,
          version: 4,
        },
        replayed: false,
      },
      true
    );
    expect(done.submission).toMatchObject({
      message: expect.stringContaining("neste aparelho (sem diferença)."),
    });
  });
});
