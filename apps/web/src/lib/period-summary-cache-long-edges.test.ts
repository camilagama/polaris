import { describe, expect, it } from "vitest";
import {
  isPeriodSummary,
  type StoredPeriodSummary,
} from "./period-summary-cache";

const summary: StoredPeriodSummary = {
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
  },
};

const entry = (date: string, to: string, days: number, unknownDays = 0) => ({
  costs: "1.00",
  date,
  days,
  netSales: "2.00",
  operatingExpenses: "0.00",
  operatingResult: "1.00",
  salesCount: 1,
  to,
  unknownDays,
});

const months = [
  entry("2026-08-15", "2026-08-31", 17),
  entry("2026-09-01", "2026-09-30", 30),
  entry("2026-10-01", "2026-10-25", 25),
];

const long = (
  daily: unknown,
  extra: Record<string, unknown> = {}
): unknown => ({
  ...summary,
  daily,
  granularity: "month",
  period: { from: "2026-08-15", to: "2026-10-25" },
  ...extra,
});

describe("the stored summary of a long period, at the edges", () => {
  it("takes a month where every day has an unknown cost", () => {
    expect(
      isPeriodSummary(
        long([months[0], entry("2026-09-01", "2026-09-30", 30, 30), months[2]])
      )
    ).toBe(true);
  });

  it("takes a last stretch of a single day after today", () => {
    expect(
      isPeriodSummary(
        long(months, {
          afterToday: entry("2026-10-26", "2026-10-26", 1),
          period: { from: "2026-08-15", to: "2026-10-26" },
        })
      )
    ).toBe(true);
  });

  it("refuses a stretch after today that stops before the end of the period", () => {
    expect(
      isPeriodSummary(
        long(months, {
          afterToday: entry("2026-10-26", "2026-12-10", 46),
          period: { from: "2026-08-15", to: "2026-12-18" },
        })
      )
    ).toBe(false);
  });

  it("refuses without throwing a series that is not a list", () => {
    expect(isPeriodSummary(long(5))).toBe(false);
    expect(isPeriodSummary(long("2026-08"))).toBe(false);
  });
});
