// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Period } from "../dashboard/result-period";
import type { PeriodSummaryState } from "../dashboard/use-period-summary";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { type HomeSelection, THIS_MONTH } from "./home-period";
import { useHomePeriod } from "./use-home-period";

const ORG = "org-a";
const ZONE = "America/Sao_Paulo";
const TODAY = "2026-10-14";
const SERVER_NOW = "2026-10-14T15:00:00.000Z";
const SEPTEMBER: Period = { from: "2026-09-01", to: "2026-09-30" };
const OCTOBER_SO_FAR: Period = { from: "2026-10-01", to: "2026-10-14" };
const LAST_MONTH: HomeSelection = { custom: null, preset: "last-month" };

const periodSummaryReads = vi.fn();
let summaryState: PeriodSummaryState;

vi.mock("../dashboard/use-period-summary", () => ({
  useComparisonReads: () => ({ comparison: null, salesComparison: null }),
  usePeriodSummary: (...args: unknown[]) => {
    periodSummaryReads(...args);
    return { refresh: () => undefined, state: summaryState };
  },
}));

function datesOf(period: Period): string[] {
  const dates: string[] = [];
  for (
    let day = new Date(`${period.from}T00:00:00Z`);
    day <= new Date(`${period.to}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() + 1)
  ) {
    dates.push(day.toISOString().slice(0, 10));
  }
  return dates;
}

function summary(period: Period): StoredPeriodSummary {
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
    daily: datesOf(period).map((date) => ({
      costs: "1.00",
      date,
      netSales: "1.00",
      operatingExpenses: "0.00",
      operatingResult: "1.00",
      salesCount: 1,
    })),
    generatedAt: SERVER_NOW,
    period,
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
}

function answered(value: StoredPeriodSummary | null): PeriodSummaryState {
  return {
    error: null,
    isLoading: false,
    serverFailed: false,
    source: "server",
    summary: value,
  };
}

function run(selection: HomeSelection, enabled = true) {
  const { result } = renderHook(() =>
    useHomePeriod({
      enabled,
      organizationId: ORG,
      selection,
      timezone: ZONE,
      today: TODAY,
    })
  );
  return result.current;
}

beforeEach(() => {
  periodSummaryReads.mockClear();
  summaryState = answered(null);
});

describe("useHomePeriod pede a leitura do período escolhido", () => {
  it("um período escolhido, com o Início podendo ler resultados: lê esse período, em primeiro plano", () => {
    const hook = run(LAST_MONTH);

    expect(hook.chosen).toBe(true);
    expect(periodSummaryReads).toHaveBeenLastCalledWith(
      ORG,
      SEPTEMBER,
      "2026-09",
      true,
      true
    );
  });

  it("quem não pode ler resultados não pede leitura nenhuma, mesmo escolhendo outro período", () => {
    const hook = run(LAST_MONTH, false);

    expect(hook.chosen).toBe(false);
    expect(periodSummaryReads).toHaveBeenLastCalledWith(
      ORG,
      SEPTEMBER,
      "2026-09",
      true,
      false
    );
  });

  it("Este mês não pede leitura do período: é a leitura da própria página", () => {
    const hook = run(THIS_MONTH);

    expect(hook.chosen).toBe(false);
    expect(periodSummaryReads.mock.lastCall?.[4]).toBe(false);
  });
});

describe("useHomePeriod só entrega as figuras do período pedido", () => {
  it("as figuras ainda na tela são as de outro período: não viram a fonte do período escolhido", () => {
    summaryState = answered(summary(OCTOBER_SO_FAR));

    const hook = run(LAST_MONTH);

    expect(hook.source).toBeNull();
    expect(hook.period).toEqual(SEPTEMBER);
  });

  it("as figuras são as do período pedido: viram a fonte", () => {
    summaryState = answered(summary(SEPTEMBER));

    const hook = run(LAST_MONTH);

    expect(hook.source).toMatchObject({ kind: "period" });
    expect(hook.source?.summary.period).toEqual(SEPTEMBER);
  });

  it("sem resposta nenhuma ainda, não há fonte", () => {
    const hook = run(LAST_MONTH);

    expect(hook.source).toBeNull();
  });
});
