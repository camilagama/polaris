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

const calls = {
  balances: vi.fn(),
  dailySales: vi.fn(),
  goals: vi.fn(),
  periodSummary: vi.fn(),
  saleList: vi.fn(),
  settings: vi.fn(),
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
    stockSettings: { get: (input: unknown) => calls.settings(input) },
  },
}));

const variant = (quantity: number) => ({
  movingAverageCost: "1.00",
  productId: "0199c2d0-0000-7000-8000-00000000b001",
  productStatus: "active" as const,
  quantity,
});

function summary(period: { from: string; to: string }) {
  return {
    cards: {
      items: 0,
      marginPercent: null,
      netSales: "0.00",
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
    daily: [],
    generatedAt: NOW.toISOString(),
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

const unauthorized = () =>
  Object.assign(new Error("UNAUTHORIZED"), {
    code: "UNAUTHORIZED",
    status: 401,
  });

/** A catalog of more than one page, the limit on, and the Baixo list answering as the test says. */
function serve(options: {
  low: { entries: unknown[]; nextCursor: string | null } | Error;
  settings?: Error;
}) {
  calls.periodSummary.mockImplementation(
    (input: { from: string; to: string }) => Promise.resolve(summary(input))
  );
  calls.goals.mockResolvedValue({ goals: [] });
  calls.dailySales.mockRejectedValue(new Error("series not under test"));
  calls.saleList.mockResolvedValue({ hasMore: false, sales: [{}] });
  if (options.settings) {
    calls.settings.mockRejectedValue(options.settings);
  } else {
    calls.settings.mockResolvedValue({ lowStockThreshold: 3 });
  }
  calls.balances.mockImplementation((input: { stock?: string }) => {
    if (input.stock === "low") {
      return options.low instanceof Error
        ? Promise.reject(options.low)
        : Promise.resolve(options.low);
    }
    if (input.stock === "without_stock") {
      return Promise.resolve({ entries: [], nextCursor: null });
    }
    return Promise.resolve({ entries: [variant(1)], nextCursor: "next" });
  });
}

let mounted: ReturnType<
  typeof renderHook<ReturnType<typeof useHome>, unknown>
> | null = null;

async function stockOnceSettled() {
  mounted = renderHook(() => useHome(ORG, "owner", ZONE));
  const { result } = mounted;
  await waitFor(() =>
    expect(result.current.state.stock.status).not.toBe("loading")
  );
  return result.current.state.stock;
}

async function sessionRefusedState() {
  mounted = renderHook(() => useHome(ORG, "owner", ZONE));
  const { result } = mounted;
  await waitFor(() => expect(result.current.state.sessionRefused).toBe(true));
  return result.current.state;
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

describe("Baixo no Início: a página cheia e a sessão recusada", () => {
  it("lista Baixo com próxima página: a contagem vem com more verdadeiro, o '100 ou mais' da tela", async () => {
    serve({
      low: { entries: [variant(1), variant(2)], nextCursor: "next" },
    });

    const stock = await stockOnceSettled();

    expect(stock).toMatchObject({
      data: { lowStock: { count: 2, more: true } },
      status: "ready",
    });
  });

  it("lista Baixo na última página: a contagem vem com more falso", async () => {
    serve({
      low: { entries: [variant(1), variant(2)], nextCursor: null },
    });

    const stock = await stockOnceSettled();

    expect(stock).toMatchObject({
      data: { lowStock: { count: 2, more: false } },
      status: "ready",
    });
  });

  it("a leitura do limite recusa a sessão: o erro sobe ao shell e a lista Baixo não é lida", async () => {
    serve({ low: { entries: [], nextCursor: null }, settings: unauthorized() });

    const state = await sessionRefusedState();

    expect(state.stock.status).toBe("loading");
    expect(
      calls.balances.mock.calls.filter(([input]) => input?.stock === "low")
    ).toHaveLength(0);
  });

  it("a leitura da lista Baixo recusa a sessão: o erro sobe ao shell", async () => {
    serve({ low: unauthorized() });

    const state = await sessionRefusedState();

    expect(state.stock.status).toBe("loading");
    expect(calls.balances).toHaveBeenCalledWith(
      expect.objectContaining({ stock: "low" })
    );
  });
});
