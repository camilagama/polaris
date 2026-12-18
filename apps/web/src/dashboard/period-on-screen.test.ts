import { describe, expect, it } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { answeredSummary, onScreen } from "./period-on-screen";
import type { Period } from "./result-period";
import type { PeriodSummaryState } from "./use-period-summary";

const TODAY = "2026-10-14";
const OCTOBER: Period = { from: "2026-10-01", to: "2026-10-31" };
const SEPTEMBER: Period = { from: "2026-09-01", to: "2026-09-30" };
const AUGUST: Period = { from: "2026-08-01", to: "2026-08-31" };

function summaryOf(
  period: Period,
  level: StoredPeriodSummary["quality"]["level"] = "complete"
): StoredPeriodSummary {
  return {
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
    daily: [],
    generatedAt: "2026-10-14T15:00:00.000Z",
    period,
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 2,
      itemLinesWithUnknownCost: 0,
      level,
      linkedExpenses: 1,
      missing: [],
      operatingExpenses: 1,
      processingFeesUnknown: 0,
      salesCount: 2,
    },
  };
}

function stateOf(
  summary: StoredPeriodSummary | null,
  source: PeriodSummaryState["source"] = "server"
): PeriodSummaryState {
  return {
    error: null,
    isLoading: false,
    serverFailed: false,
    source,
    summary,
  };
}

describe("onScreen", () => {
  it("returns the comparison of the period before the one shown", () => {
    const comparison = { days: [], period: SEPTEMBER };
    expect(onScreen(comparison, OCTOBER, TODAY)).toBe(comparison);
  });

  it("drops the comparison of any other period", () => {
    expect(onScreen({ days: [], period: AUGUST }, OCTOBER, TODAY)).toBeNull();
  });

  it("gives null when there is no comparison", () => {
    expect(onScreen(null, OCTOBER, TODAY)).toBeNull();
  });
});

describe("answeredSummary", () => {
  it("gives null for the device's copy", () => {
    expect(
      answeredSummary(stateOf(summaryOf(OCTOBER), "cache"), OCTOBER)
    ).toBeNull();
  });

  it("gives null when the figures are of another period", () => {
    expect(answeredSummary(stateOf(summaryOf(SEPTEMBER)), OCTOBER)).toBeNull();
  });

  it("gives null when there is no summary", () => {
    expect(answeredSummary(stateOf(null), OCTOBER)).toBeNull();
  });

  it("gives null for a period with no data", () => {
    expect(
      answeredSummary(stateOf(summaryOf(OCTOBER, "no_data")), OCTOBER)
    ).toBeNull();
  });

  it("returns the summary the server answered with data", () => {
    const summary = summaryOf(OCTOBER);
    expect(answeredSummary(stateOf(summary), OCTOBER)).toBe(summary);
  });
});
