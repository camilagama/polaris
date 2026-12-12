import { describe, expect, it } from "vitest";
import {
  chainRows,
  type PeriodChain,
  type PeriodQuality,
  qualitySummary,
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

const partial = (overrides: Partial<PeriodQuality>): PeriodQuality => ({
  ...completeQuality,
  level: "partial",
  ...overrides,
});

describe("qualitySummary with a single missing input", () => {
  it("writes one sale without a fee with no joiner", () => {
    expect(
      qualitySummary(
        partial({
          missing: ["unknown_processing_fee"],
          processingFeesUnknown: 1,
        })
      )
    ).toBe("Estimativa incompleta: 1 venda sem taxa.");
  });

  it("writes three item lines without a cost with no joiner", () => {
    expect(
      qualitySummary(
        partial({
          itemLinesWithUnknownCost: 3,
          missing: ["unknown_cost"],
        })
      )
    ).toBe("Estimativa incompleta: 3 itens sem custo.");
  });

  it("writes the lack of expenses alone with no joiner", () => {
    expect(qualitySummary(partial({ missing: ["no_expenses"] }))).toBe(
      "Estimativa incompleta: nenhuma despesa registrada."
    );
  });
});

describe("chainRows notes with a zero count", () => {
  const notesOf = (quality: PeriodQuality) =>
    Object.fromEntries(
      chainRows(chain, quality).map((row) => [row.id, row.note])
    );

  it("has no note on the fee lines when no fee is unknown", () => {
    const notes = notesOf(
      partial({ anticipationFeesUnknown: 0, processingFeesUnknown: 0 })
    );
    expect(notes.processingFees).toBeNull();
    expect(notes.anticipationFees).toBeNull();
  });

  it("keeps each fee note on its own line", () => {
    const notes = notesOf(
      partial({ anticipationFeesUnknown: 0, processingFeesUnknown: 1 })
    );
    expect(notes.processingFees).toBe("Não inclui 1 venda sem taxa conhecida.");
    expect(notes.anticipationFees).toBeNull();
  });

  it("groups the thousands in the count of each note", () => {
    const notes = notesOf(
      partial({
        anticipationFeesUnknown: 1272,
        itemLines: 3000,
        itemLinesWithUnknownCost: 1272,
        processingFeesUnknown: 1272,
      })
    );
    expect(notes.cogs).toBe("Não inclui 1.272 itens sem custo conhecido.");
    expect(notes.processingFees).toBe(
      "Não inclui 1.272 vendas sem taxa conhecida."
    );
    expect(notes.anticipationFees).toBe(
      "Não inclui 1.272 vendas sem taxa conhecida."
    );
  });
});
