import { describe, expect, it } from "vitest";
import {
  chainRows,
  type PeriodChain,
  type PeriodQuality,
} from "./dashboard-model";

const completeQuality: PeriodQuality = {
  anticipationFeesUnknown: 0,
  itemLines: 4,
  itemLinesWithUnknownCost: 0,
  level: "complete",
  linkedExpenses: 1,
  missing: [],
  operatingExpenses: 2,
  processingFeesUnknown: 0,
  salesCount: 3,
};

const chain: PeriodChain = {
  anticipationFees: "0.00",
  cogs: "60.00",
  commercialSurcharges: "5.00",
  contributionMargin: "68.50",
  discounts: "10.00",
  estimatedOperatingResult: "-12.30",
  grossProfit: "70.00",
  grossSales: "150.00",
  linkedExpenses: "2.00",
  netSales: "130.00",
  operatingExpenses: "80.80",
  processingFees: "4.50",
  returns: "10.00",
};

function cogsNote(itemLines: number): string | null | undefined {
  const rows = chainRows(chain, {
    ...completeQuality,
    itemLines,
    itemLinesWithUnknownCost: itemLines,
  });
  return rows.find((row) => row.id === "cogs")?.note;
}

describe("the CMV note when no cost is known", () => {
  it("writes the item count with the thousands separator", () => {
    expect(cogsNote(1248)).toBe(
      "Nenhum dos 1.248 itens vendidos tem custo conhecido."
    );
  });

  it("keeps small counts bare and the singular as it was", () => {
    expect(cogsNote(4)).toBe(
      "Nenhum dos 4 itens vendidos tem custo conhecido."
    );
    expect(cogsNote(1)).toBe("O item vendido não tem custo conhecido.");
  });
});
