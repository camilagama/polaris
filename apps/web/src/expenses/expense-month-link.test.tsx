// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ResultChain } from "../dashboard/result-chain";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";

const STORE_TODAY = "2026-11-10";

function linkOfPeriod(period: StoredPeriodSummary["period"]) {
  const summary: StoredPeriodSummary = {
    cards: {
      items: 5,
      marginPercent: "40.00",
      netSales: "250.00",
      operatingResult: "100.00",
      salesCount: 5,
      ticket: "50.00",
    },
    chain: {
      anticipationFees: "0.00",
      cogs: "150.00",
      commercialSurcharges: "0.00",
      contributionMargin: "100.00",
      discounts: "0.00",
      estimatedOperatingResult: "100.00",
      grossProfit: "100.00",
      grossSales: "250.00",
      linkedExpenses: "0.00",
      netSales: "250.00",
      operatingExpenses: "0.00",
      processingFees: "0.00",
      returns: "0.00",
    },
    daily: [],
    generatedAt: "2026-11-10T15:00:00.000Z",
    period,
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 5,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 5,
    },
  };
  render(
    <ResultChain canCreateExpense storeToday={STORE_TODAY} summary={summary} />
  );
  return screen
    .getByRole("link", { name: "Ver despesas" })
    .getAttribute("href");
}

afterEach(cleanup);

describe("\u201cVer despesas\u201d e o mês do período", () => {
  it("um período de um mês à frente abre Despesas naquele mês", () => {
    expect(linkOfPeriod({ from: "2026-12-01", to: "2026-12-31" })).toBe(
      "/expenses?mes=2026-12"
    );
  });

  it("dias já passados do mês atual abrem Despesas como o menu, sem fixar o mês", () => {
    expect(linkOfPeriod({ from: "2026-11-01", to: "2026-11-07" })).toBe(
      "/expenses"
    );
  });
});
