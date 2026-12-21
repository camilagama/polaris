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

interface Variant {
  movingAverageCost: string | null;
  productId: string;
  productStatus: "active" | "archived";
  quantity: number;
}

const variant = (
  quantity: number,
  productStatus: Variant["productStatus"] = "active"
): Variant => ({
  movingAverageCost: "1.00",
  productId: "0199c2d0-0000-7000-8000-00000000b001",
  productStatus,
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

function serve(options: {
  limit: number | null | Error;
  whole?: Variant[];
  wide?: { entries: Variant[]; nextCursor: string | null };
}) {
  calls.periodSummary.mockImplementation(
    (input: { from: string; to: string }) => Promise.resolve(summary(input))
  );
  calls.goals.mockResolvedValue({ goals: [] });
  calls.dailySales.mockRejectedValue(new Error("series not under test"));
  calls.saleList.mockResolvedValue({ hasMore: false, sales: [{}] });
  if (options.limit instanceof Error) {
    calls.settings.mockRejectedValue(options.limit);
  } else {
    calls.settings.mockResolvedValue({ lowStockThreshold: options.limit });
  }
  calls.balances.mockImplementation((input: { stock?: string }) => {
    if (input.stock === "low") {
      return Promise.resolve({
        entries: [variant(2), variant(3)],
        nextCursor: null,
      });
    }
    if (input.stock === "without_stock") {
      return Promise.resolve({ entries: [], nextCursor: null });
    }
    return Promise.resolve(
      options.wide ?? { entries: options.whole ?? [], nextCursor: null }
    );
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

const lowReads = () =>
  calls.balances.mock.calls.filter(([input]) => input?.stock === "low");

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

describe("o Início conta as variantes com saldo baixo", () => {
  it("catálogo inteiro: conta o saldo acima de zero e até o limite, sem ler a lista Baixo", async () => {
    serve({
      limit: 3,
      whole: [
        variant(0),
        variant(1),
        variant(3),
        variant(4),
        variant(2, "archived"),
      ],
    });

    const stock = await stockOnceSettled();

    expect(stock).toMatchObject({
      data: { lowStock: { count: 2, more: false } },
      status: "ready",
    });
    expect(lowReads()).toHaveLength(0);
  });

  it("o saldo zero não é baixo", async () => {
    serve({ limit: 5, whole: [variant(0), variant(0)] });

    const stock = await stockOnceSettled();

    expect(stock).toMatchObject({ status: "ready" });
    expect(stock.status === "ready" && stock.data.lowStock?.count).toBeFalsy();
  });

  it("catálogo com mais de uma página: lê a lista Baixo dos produtos ativos, a mesma do Estoque", async () => {
    serve({
      limit: 3,
      wide: { entries: [variant(1)], nextCursor: "next" },
    });

    const stock = await stockOnceSettled();

    expect(lowReads()).toEqual([
      [
        {
          limit: 100,
          organizationId: ORG,
          productStatus: "active",
          stock: "low",
        },
      ],
    ]);
    expect(stock).toMatchObject({
      data: { lowStock: { count: 2, more: false } },
    });
  });

  it("aviso desligado: nenhuma leitura de saldo a mais e o bloco sai como o de hoje, sem a chave", async () => {
    serve({ limit: null, whole: [variant(0), variant(1)] });

    const stock = await stockOnceSettled();

    expect(lowReads()).toHaveLength(0);
    expect(stock.status === "ready" && "lowStock" in stock.data).toBe(false);
  });

  it("aviso desligado com catálogo grande também não lê a lista Baixo", async () => {
    serve({ limit: null, wide: { entries: [variant(1)], nextCursor: "next" } });

    await stockOnceSettled();

    expect(lowReads()).toHaveLength(0);
  });

  it("a leitura do limite falha: nenhuma linha nem número inventado, e o resto do estoque segue", async () => {
    serve({ limit: new Error("sem rede"), whole: [variant(0), variant(1)] });

    const stock = await stockOnceSettled();

    expect(stock).toMatchObject({
      data: { withoutStock: { count: 1 } },
      status: "ready",
    });
    expect(stock.status === "ready" && "lowStock" in stock.data).toBe(false);
  });

  it("a leitura da lista Baixo falha: nenhuma linha, e 'sem saldo' continua", async () => {
    serve({ limit: 3, wide: { entries: [variant(1)], nextCursor: "next" } });
    const answer = calls.balances.getMockImplementation();
    calls.balances.mockImplementation((input: { stock?: string }) =>
      input.stock === "low"
        ? Promise.reject(new Error("falhou"))
        : answer?.(input)
    );

    const stock = await stockOnceSettled();

    expect(stock).toMatchObject({ status: "ready" });
    expect(stock.status === "ready" && "lowStock" in stock.data).toBe(false);
  });
});
