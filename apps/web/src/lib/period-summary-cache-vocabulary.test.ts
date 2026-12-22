import { describe, expect, it } from "vitest";
import {
  isPeriodSummary,
  type StoredPeriodSummary,
} from "./period-summary-cache";

const summary = (
  quality: Partial<StoredPeriodSummary["quality"]> = {}
): StoredPeriodSummary => ({
  cards: {
    items: 3,
    marginPercent: "52.69",
    netSales: "130.00",
    operatingResult: "38.50",
    salesCount: 2,
    ticket: "65.00",
  },
  chain: {
    anticipationFees: "0.00",
    cogs: "60.00",
    commercialSurcharges: "5.00",
    contributionMargin: "68.50",
    discounts: "10.00",
    estimatedOperatingResult: "38.50",
    grossProfit: "70.00",
    grossSales: "150.00",
    linkedExpenses: "2.00",
    netSales: "130.00",
    operatingExpenses: "30.00",
    processingFees: "4.50",
    returns: "10.00",
  },
  generatedAt: "2026-10-28T12:00:00.000Z",
  period: { from: "2026-10-01", to: "2026-10-28" },
  quality: {
    anticipationFeesUnknown: 0,
    itemLines: 2,
    itemLinesWithUnknownCost: 0,
    level: "complete",
    linkedExpenses: 1,
    missing: [],
    operatingExpenses: 1,
    processingFeesUnknown: 0,
    salesCount: 2,
    ...quality,
  },
});

describe("the quality words the server writes into a kept summary", () => {
  it.each([
    "no_expenses",
    "no_sales",
    "unknown_anticipation_fee",
    "unknown_cost",
    "unknown_processing_fee",
  ])("keeps a copy whose missing list has %s", (code) => {
    expect(isPeriodSummary(summary({ missing: [code as never] }))).toBe(true);
  });

  it("keeps a copy that lists every missing code at once", () => {
    expect(
      isPeriodSummary(
        summary({
          missing: [
            "no_expenses",
            "no_sales",
            "unknown_anticipation_fee",
            "unknown_cost",
            "unknown_processing_fee",
          ],
        })
      )
    ).toBe(true);
  });

  it.each(["complete", "no_data", "partial"])(
    "keeps a copy of level %s",
    (level) => {
      expect(isPeriodSummary(summary({ level: level as never }))).toBe(true);
    }
  );

  it("refuses a code or a level the bundle does not know", () => {
    expect(
      isPeriodSummary(summary({ missing: ["unknown_tax" as never] }))
    ).toBe(false);
    expect(isPeriodSummary(summary({ level: "almost" as never }))).toBe(false);
  });
});

describe("a monthly series with no months", () => {
  const monthly = (period: { from: string; to: string }) => ({
    ...summary(),
    daily: [],
    granularity: "month",
    period,
  });

  it("refuses an empty series for an ordinary period", () => {
    expect(
      isPeriodSummary(monthly({ from: "2026-10-01", to: "2026-10-28" }))
    ).toBe(false);
  });

  it("refuses an empty series for a period that ends the day before it starts (the length guard alone)", () => {
    expect(
      isPeriodSummary(monthly({ from: "2026-10-26", to: "2026-10-25" }))
    ).toBe(false);
  });
});
