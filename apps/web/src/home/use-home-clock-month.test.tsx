// @vitest-environment happy-dom
import { renderHook, waitFor } from "@testing-library/react";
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

const SERVER_NOW_OTHER_MONTH = "2026-11-02T15:00:00.000Z";

let mounted: ReturnType<
  typeof renderHook<ReturnType<typeof useHome>, unknown>
> | null = null;

/** The store's clock (`generatedAt`) says `serverNow`; the device's clock, faked, says NOW (23 Oct 2026). */
function serve(serverNow: string) {
  calls.periodSummary.mockImplementation(
    (input: { from: string; to: string }) =>
      Promise.resolve(summary(input, "10.00", serverNow))
  );
  calls.goals.mockResolvedValue({ goals: [] });
  calls.dailySales.mockRejectedValue(new Error("series not under test"));
  calls.saleList.mockResolvedValue({ hasMore: false, sales: [{}] });
  calls.balances.mockResolvedValue({ entries: [], nextCursor: null });
}

async function figuresOnceReady() {
  mounted = renderHook(() => useHome(ORG, "owner", ZONE));
  const { result } = mounted;
  await waitFor(() =>
    expect(result.current.state.figures.status).toBe("ready")
  );
  return result.current.state.figures;
}

const monthReads = (from: string) =>
  calls.periodSummary.mock.calls.filter(([input]) => input.from === from);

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

describe("o mês do Início segue o relógio do servidor, não o do aparelho", () => {
  it("o aparelho no mês errado: os números são relidos para o mês do servidor", async () => {
    serve(SERVER_NOW_OTHER_MONTH);

    const figures = await figuresOnceReady();

    expect(figures).toMatchObject({
      data: {
        month: { period: { from: "2026-11-01", to: "2026-11-30" } },
        today: "2026-11-02",
      },
    });
    expect(calls.periodSummary.mock.calls[0]?.[0]).toMatchObject({
      from: "2026-10-01",
    });
    expect(monthReads("2026-11-01")).toHaveLength(1);
  });

  it("o mesmo mês no aparelho e no servidor: o mês é lido uma vez só", async () => {
    serve(NOW.toISOString());

    const figures = await figuresOnceReady();

    expect(figures).toMatchObject({
      data: {
        month: { period: { from: "2026-10-01", to: "2026-10-31" } },
        today: "2026-10-23",
      },
    });
    expect(monthReads("2026-10-01")).toHaveLength(1);
  });

  it("o servidor já no mês seguinte em UTC, mas ainda no último dia do mês em São Paulo: o mês é lido uma vez só", async () => {
    serve("2026-11-01T01:00:00.000Z");

    const figures = await figuresOnceReady();

    expect(figures).toMatchObject({
      data: {
        month: { period: { from: "2026-10-01", to: "2026-10-31" } },
        today: "2026-10-31",
      },
    });
    expect(monthReads("2026-10-01")).toHaveLength(1);
    expect(monthReads("2026-11-01")).toHaveLength(0);
  });
});
