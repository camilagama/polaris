// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFirstSteps } from "../app-shell/first-steps";
import { clearPeriodSummaryCaches } from "../lib/period-summary-cache";
import { forgetLargeCatalog } from "./home-inventory";
import { rhythmPeriod } from "./home-rhythm-model";
import { useHome } from "./use-home";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const ZONE = "America/Sao_Paulo";
const NOW = new Date("2026-10-23T15:00:00.000Z");
const DAY = 86_400_000;

const workerAnswers = vi.hoisted(() => vi.fn());

const calls = {
  balances: vi.fn(),
  dailySales: vi.fn(),
  goals: vi.fn(),
  periodSummary: vi.fn(),
  saleList: vi.fn(),
};

vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => true },
  useConnectionReturn: () => true,
  workerAnswers: () => workerAnswers(),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: { list: (input: unknown) => calls.goals(input) },
    inventory: { listBalances: (input: unknown) => calls.balances(input) },
    report: {
      dailySales: (input: unknown, options: unknown) =>
        calls.dailySales(input, options),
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

/** A complete answer of `report.periodSummary`, as the server sends it: one sale in the month, or none (`sold` false). */
function summary(period: { from: string; to: string }, sold = true) {
  return {
    cards: {
      items: sold ? 3 : 0,
      marginPercent: null,
      netSales: sold ? "130.00" : "0.00",
      operatingResult: "0.00",
      salesCount: sold ? 2 : 0,
      ticket: sold ? "65.00" : "0.00",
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
    generatedAt: NOW.toISOString(),
    period,
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: sold ? 2 : 0,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: sold ? 2 : 0,
    },
  };
}

const transient = () => new ORPCError("SERVICE_UNAVAILABLE");
const TODAY = NOW.toISOString().slice(0, 10);
const asked = rhythmPeriod(TODAY);
const days = datesOf(asked.from, asked.to);
const series = {
  count: days.map(() => 0),
  from: asked.from,
  net: days.map(() => "0.00"),
};

const settle = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

function serve() {
  calls.periodSummary.mockImplementation(
    (input: { from: string; to: string }) => Promise.resolve(summary(input))
  );
  calls.goals.mockResolvedValue({ goals: [] });
  calls.saleList.mockResolvedValue({ hasMore: false, sales: [] });
  calls.balances.mockResolvedValue({ entries: [], nextCursor: null });
}

let mounted: ReturnType<
  typeof renderHook<ReturnType<typeof useHome>, unknown>
> | null = null;

beforeEach(() => {
  vi.useFakeTimers({
    now: NOW,
    toFake: [
      "Date",
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
    ],
  });
  for (const call of Object.values(calls)) {
    call.mockReset();
  }
  workerAnswers.mockReset();
  workerAnswers.mockResolvedValue(true);
  forgetLargeCatalog();
  window.sessionStorage.clear();
  clearPeriodSummaryCaches(window.localStorage);
  clearFirstSteps();
  serve();
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.useRealTimers();
});

describe("o Início: a leitura do mapa deixada para trás não tenta de novo", () => {
  it("sair da tela depois da 1ª falha passageira não faz a 2ª chamada", async () => {
    calls.dailySales.mockRejectedValue(transient());
    mounted = renderHook(() => useHome(ORG, "owner", ZONE));
    await settle(0);
    expect(calls.dailySales).toHaveBeenCalledTimes(1);

    mounted.unmount();
    mounted = null;
    await settle(10_000);

    expect(calls.dailySales).toHaveBeenCalledTimes(1);
  });

  it("atualizar o Início depois da 1ª falha: a leitura antiga do mapa não tenta de novo", async () => {
    calls.dailySales
      .mockRejectedValueOnce(transient())
      .mockResolvedValue(series);
    mounted = renderHook(() => useHome(ORG, "owner", ZONE));
    await settle(0);

    act(() => mounted?.result.current.reload());
    await settle(10_000);

    expect(calls.dailySales).toHaveBeenCalledTimes(2);
    expect(mounted.result.current.state.rhythm.status).toBe("ready");
  });

  it("a leitura em curso deixada para trás tem o signal cancelado e nenhum erro aparece", async () => {
    calls.dailySales.mockImplementationOnce(
      (_input: unknown, options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener("abort", () =>
            reject(options.signal.reason)
          );
        })
    );
    calls.dailySales.mockResolvedValue(series);
    mounted = renderHook(() => useHome(ORG, "owner", ZONE));
    await settle(0);
    const firstCall = calls.dailySales.mock.calls[0]?.at(1) as
      | { signal: AbortSignal }
      | undefined;
    const left = firstCall?.signal as AbortSignal;
    expect(left.aborted).toBe(false);

    act(() => mounted?.result.current.reload());
    await settle(300);

    expect(left.aborted).toBe(true);
    expect(workerAnswers).not.toHaveBeenCalled();
    expect(mounted.result.current.state.rhythm.status).toBe("ready");
  });

  it("sem sair, a 2ª tentativa responde e o mapa aparece", async () => {
    calls.dailySales
      .mockRejectedValueOnce(transient())
      .mockResolvedValue(series);
    mounted = renderHook(() => useHome(ORG, "owner", ZONE));

    await settle(10_000);

    expect(calls.dailySales).toHaveBeenCalledTimes(2);
    expect(mounted.result.current.state.rhythm.status).toBe("ready");
  });
});
