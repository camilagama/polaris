// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import type { Period } from "./result-period";
import { useComparisonReads } from "./use-period-summary";

const periodSummary = vi.hoisted(() => vi.fn());
const dailySales = vi.hoisted(() => vi.fn());

vi.mock("../lib/browser-connection", () => ({
  browserConnection: {
    isOnline: () => true,
    mayRetryRead: () => true,
  },
  useConnectionOnline: () => true,
}));
vi.mock("../offline/runtime/runtime-context", () => ({
  useRuntimeSnapshot: () => ({ status: "unavailable" }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    report: {
      dailySales: (input: unknown, options: unknown) =>
        dailySales(input, options),
      periodSummary: (input: unknown, options: unknown) =>
        periodSummary(input, options),
    },
  },
}));

const BEFORE: Period = { from: "2026-09-01", to: "2026-09-03" };
const DATES = ["2026-09-01", "2026-09-02", "2026-09-03"];

function summaryOf(period: Period, salesCount: number): StoredPeriodSummary {
  return {
    cards: {
      items: 3,
      marginPercent: null,
      netSales: "130.00",
      operatingResult: "0.00",
      salesCount: 2,
      ticket: "65.00",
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
    daily: DATES.map((date) => ({ date, netSales: "10.00", salesCount })),
    generatedAt: "2026-10-23T15:00:00.000Z",
    period,
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 2,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 2,
    },
  };
}

const salesSeries = {
  count: [7, 8, 9],
  from: BEFORE.from,
  net: ["1.00", "2.00", "3.00"],
};

const noAnswer = () =>
  Object.assign(new Error("sem resposta"), { name: "NoWorkerAnswerError" });

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const salesOf = (days: readonly { salesCount: number }[] | undefined) =>
  days?.map((day) => day.salesCount);

beforeEach(() => {
  periodSummary.mockReset();
  dailySales.mockReset();
  dailySales.mockResolvedValue(salesSeries);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useComparisonReads: o que a leitura do período anterior aceita", () => {
  it("controle: uma resposta do motor no formato do servidor vira o comparativo e dispensa o dailySales", async () => {
    periodSummary.mockResolvedValue(summaryOf(BEFORE, 1));
    const { result } = renderHook(() =>
      useComparisonReads("org-a", BEFORE, BEFORE)
    );
    await waitFor(() => expect(result.current.comparison).not.toBeNull());
    expect(salesOf(result.current.comparison?.days)).toEqual([1, 1, 1]);
    expect(dailySales).not.toHaveBeenCalled();
  });

  it("uma resposta com `daily` mas fora do formato do servidor (proxy, portal) não vira comparativo: as vendas caem para o dailySales", async () => {
    periodSummary.mockResolvedValue({
      daily: DATES.map((date) => ({
        date,
        netSales: "999.00",
        salesCount: 99,
      })),
    });
    const { result } = renderHook(() =>
      useComparisonReads("org-a", BEFORE, BEFORE)
    );
    await waitFor(() => expect(dailySales).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(salesOf(result.current.salesComparison?.days)).toEqual([7, 8, 9])
    );
    expect(result.current.comparison).toBeNull();
  });

  it("outra loja com o mesmo período não herda os dias lidos da primeira: lê de novo e espera sem comparativo", async () => {
    periodSummary.mockResolvedValueOnce(summaryOf(BEFORE, 1));
    const { rerender, result } = renderHook(
      ({ organizationId }: { organizationId: string }) =>
        useComparisonReads(organizationId, BEFORE, BEFORE),
      { initialProps: { organizationId: "org-a" } }
    );
    await waitFor(() => expect(result.current.comparison).not.toBeNull());

    const second = deferred<StoredPeriodSummary>();
    periodSummary.mockReturnValueOnce(second.promise);
    rerender({ organizationId: "org-b" });

    expect(result.current.comparison).toBeNull();
    expect(result.current.salesComparison).toBeNull();
    await waitFor(() => expect(periodSummary).toHaveBeenCalledTimes(2));
    expect(periodSummary.mock.calls[1]?.[0]).toMatchObject({
      organizationId: "org-b",
    });

    await act(async () => {
      second.resolve(summaryOf(BEFORE, 5));
      await second.promise;
    });
    await waitFor(() =>
      expect(salesOf(result.current.comparison?.days)).toEqual([5, 5, 5])
    );
  });

  it("uma falha de rede do comparativo não é tentada de novo: gasta uma chamada só, mesmo com o freio da aba liberado", async () => {
    vi.useFakeTimers({
      now: new Date("2026-10-23T15:00:00.000Z"),
      toFake: [
        "Date",
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "clearInterval",
      ],
    });
    periodSummary.mockRejectedValue(noAnswer());
    const { result } = renderHook(() =>
      useComparisonReads("org-a", BEFORE, BEFORE)
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(periodSummary).toHaveBeenCalledTimes(1);
    expect(dailySales).toHaveBeenCalledTimes(1);
    expect(salesOf(result.current.salesComparison?.days)).toEqual([7, 8, 9]);
  });
});
