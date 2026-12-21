// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFirstSteps } from "../app-shell/first-steps";
import { clearPeriodSummaryCaches } from "../lib/period-summary-cache";
import { forgetLargeCatalog } from "./home-inventory";
import { useHome } from "./use-home";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const ZONE = "America/Sao_Paulo";
const NOW = new Date("2026-10-23T15:00:00.000Z");
const DAY = 86_400_000;

const calls = {
  balances: vi.fn(),
  dailySales: vi.fn(),
  goals: vi.fn(),
  periodSummary: vi.fn(),
  saleList: vi.fn(),
};

vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => false },
  useConnectionReturn: () => true,
  workerAnswers: async () => true,
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: { list: (input: unknown) => calls.goals(input) },
    inventory: { listBalances: (input: unknown) => calls.balances(input) },
    report: {
      dailySales: (input: unknown) => calls.dailySales(input),
      periodSummary: (input: unknown) => calls.periodSummary(input),
    },
    sale: { list: (input: unknown) => calls.saleList(input) },
  },
}));

function datesOf(from: string, to: string): string[] {
  const dates: string[] = [];
  for (
    let time = Date.parse(`${from}T00:00:00.000Z`);
    time <= Date.parse(`${to}T00:00:00.000Z`);
    time += DAY
  ) {
    dates.push(new Date(time).toISOString().slice(0, 10));
  }
  return dates;
}

function summary(
  period: { from: string; to: string },
  netSales: string,
  generatedAt: string
) {
  return {
    cards: {
      items: 0,
      marginPercent: null,
      netSales,
      operatingResult: "0.00",
      salesCount: 0,
      ticket: "0.00",
    },
    chain: {
      anticipationFees: "0.00",
      cogs: "0.00",
      commercialSurcharges: "0.00",
      contributionMargin: "0.00",
      discounts: "0.00",
      estimatedOperatingResult: "0.00",
      grossProfit: "0.00",
      grossSales: "0.00",
      linkedExpenses: "0.00",
      netSales: "0.00",
      operatingExpenses: "0.00",
      processingFees: "0.00",
      returns: "0.00",
    },
    daily: datesOf(period.from, period.to).map((date) => ({
      date,
      netSales: "0.00",
      salesCount: 0,
    })),
    generatedAt,
    period,
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 0,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 0,
    },
  };
}

const answered = (code: string, status: number) =>
  Object.assign(new Error(code), { code, status });

let mounted: ReturnType<
  typeof renderHook<ReturnType<typeof useHome>, unknown>
> | null = null;

/** The store answers every summary with `sales.current` as the month's net sales; the other blocks are quiet. */
function serve(sales: { current: string }) {
  calls.periodSummary.mockImplementation(
    (input: { from: string; to: string }) =>
      Promise.resolve(summary(input, sales.current, NOW.toISOString()))
  );
  calls.goals.mockResolvedValue({ goals: [] });
  calls.dailySales.mockRejectedValue(new Error("series not under test"));
  calls.saleList.mockResolvedValue({ hasMore: false, sales: [{}] });
  calls.balances.mockResolvedValue({ entries: [], nextCursor: null });
}

function monthSales(state: ReturnType<typeof useHome>["state"]) {
  return state.figures.status === "ready"
    ? state.figures.data.month.cards.netSales
    : state.figures.status;
}

async function openedWith(sales: { current: string }) {
  serve(sales);
  mounted = renderHook(() => useHome(ORG, "owner", ZONE));
  const { result } = mounted;
  await waitFor(() =>
    expect(monthSales(result.current.state)).toBe(sales.current)
  );
  return result;
}

async function refreshed(result: { current: ReturnType<typeof useHome> }) {
  act(() => result.current.reload());
  await waitFor(() => expect(result.current.reloading).toBe(false));
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  for (const call of Object.values(calls)) {
    call.mockReset();
  }
  forgetLargeCatalog();
  window.sessionStorage.clear();
  clearPeriodSummaryCaches(window.localStorage);
  clearFirstSteps();
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.useRealTimers();
});

describe("Atualizar no Início: o que a tela mostra depois da leitura nova", () => {
  it("os números novos do servidor tomam o lugar dos que estavam na tela", async () => {
    const sales = { current: "10.00" };
    const result = await openedWith(sales);

    sales.current = "25.00";
    await refreshed(result);

    expect(monthSales(result.current.state)).toBe("25.00");
  });

  it("o servidor falha na leitura nova: os números da última leitura continuam na tela", async () => {
    const result = await openedWith({ current: "10.00" });

    calls.periodSummary.mockReset();
    calls.periodSummary.mockRejectedValue(
      answered("INTERNAL_SERVER_ERROR", 500)
    );
    await refreshed(result);

    expect(calls.periodSummary).toHaveBeenCalled();
    expect(monthSales(result.current.state)).toBe("10.00");
  });
});
