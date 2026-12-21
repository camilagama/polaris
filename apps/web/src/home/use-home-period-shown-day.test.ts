// @vitest-environment happy-dom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Period } from "../dashboard/result-period";
import type { PeriodSummaryState } from "../dashboard/use-period-summary";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { type HomeSelection, selectionPeriod, THIS_MONTH } from "./home-period";
import { useHomePeriod } from "./use-home-period";

const ORG = "org-a";
const ZONE = "America/Sao_Paulo";
const SERVER_NOW = "2026-10-14T15:00:00.000Z";
const SERVER_DAY = "2026-10-14";
const DEVICE_DAY = "2026-10-13";
const DAY = 86_400_000;

const comparisonReads = vi.fn();
let summaryState: PeriodSummaryState;

vi.mock("../dashboard/use-period-summary", () => ({
  useComparisonReads: (
    organizationId: string,
    compared: Period | null,
    comparedResult: Period | null
  ) => {
    comparisonReads(organizationId, compared, comparedResult);
    return {
      comparison: compared ? { days: [], period: compared } : null,
      salesComparison: comparedResult
        ? { days: [], period: comparedResult }
        : null,
    };
  },
  usePeriodSummary: () => ({ refresh: () => undefined, state: summaryState }),
}));

function summary(period: Period): StoredPeriodSummary {
  const daily: StoredPeriodSummary["daily"] = [];
  for (
    let time = Date.parse(`${period.from}T00:00:00.000Z`);
    time <= Date.parse(`${period.to}T00:00:00.000Z`);
    time += DAY
  ) {
    daily.push({
      costs: "1.00",
      date: new Date(time).toISOString().slice(0, 10),
      netSales: "1.00",
      operatingExpenses: "0.00",
      operatingResult: "1.00",
      salesCount: 1,
    });
  }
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
    daily,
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

function answered(value: StoredPeriodSummary): PeriodSummaryState {
  return {
    error: null,
    isLoading: false,
    serverFailed: false,
    source: "server",
    summary: value,
  };
}

function runHook(selection: HomeSelection, today: string) {
  const { result } = renderHook(() =>
    useHomePeriod({
      enabled: true,
      organizationId: ORG,
      selection,
      timezone: ZONE,
      today,
    })
  );
  return result.current;
}

describe("useHomePeriod segue o dia da resposta quando o aparelho está atrás do servidor", () => {
  const TODAY_ONLY: Period = { from: SERVER_DAY, to: SERVER_DAY };
  const YESTERDAY: Period = { from: DEVICE_DAY, to: DEVICE_DAY };
  const selection: HomeSelection = { custom: TODAY_ONLY, preset: "custom" };

  beforeEach(() => {
    comparisonReads.mockClear();
    summaryState = answered(summary(TODAY_ONLY));
  });

  it("as duas comparações na tela são as do dia da loja", () => {
    const { source } = runHook(selection, DEVICE_DAY);

    expect(source?.comparison?.period).toEqual(YESTERDAY);
    expect(source?.salesComparison?.period).toEqual(YESTERDAY);
  });

  it("a fonte das figuras e o hoje devolvido são o dia da loja, não o do aparelho", () => {
    const { source, today } = runHook(selection, DEVICE_DAY);

    expect(source?.today).toBe(SERVER_DAY);
    expect(today).toBe(SERVER_DAY);
  });
});

describe("useHomePeriod com Este mês escolhido", () => {
  it("mesmo com a resposta do próprio mês ainda na tela, nenhuma comparação é lida", () => {
    comparisonReads.mockClear();
    summaryState = answered(summary(selectionPeriod(THIS_MONTH, SERVER_DAY)));

    runHook(THIS_MONTH, SERVER_DAY);

    expect(comparisonReads).toHaveBeenLastCalledWith(ORG, null, null);
  });
});
