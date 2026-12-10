// @vitest-environment happy-dom
import { renderHook, waitFor } from "@testing-library/react";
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

function serve(answer: (period: { from: string; to: string }) => unknown) {
  calls.periodSummary.mockImplementation(
    (input: { from: string; to: string }) => Promise.resolve(answer(input))
  );
  calls.goals.mockResolvedValue({ goals: [] });
  calls.dailySales.mockRejectedValue(new Error("series not under test"));
  calls.saleList.mockResolvedValue({ hasMore: false, sales: [] });
  calls.balances.mockResolvedValue({ entries: [], nextCursor: null });
}

let mounted: ReturnType<
  typeof renderHook<ReturnType<typeof useHome>, unknown>
> | null = null;

async function figuresOnceSettled() {
  mounted = renderHook(() => useHome(ORG, "owner", ZONE));
  const { result } = mounted;
  await waitFor(() =>
    expect(result.current.state.figures.status).not.toBe("loading")
  );
  return result.current.state.figures;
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

describe("o Início só aceita a resposta de resumo que o servidor manda", () => {
  it("o resumo completo vira números prontos (controle)", async () => {
    serve(summary);

    const figures = await figuresOnceSettled();

    expect(figures.status).toBe("ready");
  });

  it("um resumo válido sem a série diária não vira números: o Início responde como se o servidor não tivesse respondido", async () => {
    serve((period) => {
      const { daily: _omitted, ...withoutDaily } = summary(period);
      return withoutDaily;
    });

    const figures = await figuresOnceSettled();

    expect(figures).toEqual({ retryable: true, status: "error" });
  });
});

describe("o Início só desenha o mapa com a série que o servidor manda para o período pedido", () => {
  const TODAY = NOW.toISOString().slice(0, 10);
  const asked = rhythmPeriod(TODAY);
  const days = datesOf(asked.from, asked.to);
  const seriesFor = (from: string, length: number) => ({
    count: Array.from({ length }, () => 0),
    from,
    net: Array.from({ length }, () => "0.00"),
  });

  async function rhythmOnceSettled() {
    mounted = renderHook(() => useHome(ORG, "owner", ZONE));
    const { result } = mounted;
    await waitFor(() =>
      expect(result.current.state.rhythm.status).not.toBe("loading")
    );
    return result.current.state.rhythm;
  }

  it("a série do período pedido vira o mapa (controle)", async () => {
    serve(summary);
    calls.dailySales.mockReset();
    calls.dailySales.mockResolvedValue(seriesFor(asked.from, days.length));

    const rhythm = await rhythmOnceSettled();

    expect(rhythm.status).toBe("ready");
  });

  it("um corpo que não é série (página de portal, proxy) vira erro com 'Tentar novamente', nunca o mapa", async () => {
    serve(summary);
    calls.dailySales.mockReset();
    calls.dailySales.mockResolvedValue({ unexpected: true });

    const rhythm = await rhythmOnceSettled();

    expect(rhythm).toEqual({ retryable: true, status: "error" });
  });

  it("uma série de outro período (começa um dia depois) não vira o mapa", async () => {
    serve(summary);
    calls.dailySales.mockReset();
    calls.dailySales.mockResolvedValue(
      seriesFor(days[1] as string, days.length)
    );

    const rhythm = await rhythmOnceSettled();

    expect(rhythm).toEqual({ retryable: true, status: "error" });
  });

  it("uma série com um dia a menos que o período pedido não vira o mapa", async () => {
    serve(summary);
    calls.dailySales.mockReset();
    calls.dailySales.mockResolvedValue(seriesFor(asked.from, days.length - 1));

    const rhythm = await rhythmOnceSettled();

    expect(rhythm).toEqual({ retryable: true, status: "error" });
  });
});

const entryOf = (quantity: number, index: number) => ({
  isDefaultVariant: true,
  listPrice: "10.00",
  movingAverageCost: "5.00",
  productId: `product-${index}`,
  productName: `Produto ${index}`,
  productStatus: "active",
  quantity,
  sku: null,
  updatedAt: null,
  values: [],
  variantId: `variant-${index}`,
  version: 0,
});

describe("o passo 'tem estoque' do checklist, com mais de 100 variantes (leitura estreita)", () => {
  /** The server's list for the two filters the Início asks for: every variant, or only the ones with stock. */
  function serveCatalog(quantities: number[]) {
    serve((period) => summary(period, false));
    calls.balances.mockImplementation(
      (input: { limit: number; stock?: string }) => {
        const rows = quantities
          .map((quantity, index) => entryOf(quantity, index))
          .filter(
            (entry) => input.stock !== "with_stock" || entry.quantity > 0
          );
        return Promise.resolve({
          entries: rows.slice(0, input.limit),
          nextCursor: rows.length > input.limit ? "mais" : null,
        });
      }
    );
  }

  async function checklistOnceSettled() {
    mounted = renderHook(() => useHome(ORG, "owner", ZONE));
    const { result } = mounted;
    await waitFor(() =>
      expect(result.current.state.checklist.status).not.toBe("loading")
    );
    return result.current.state.checklist;
  }

  it("com uma variante com estoque entre as 102, o passo está feito (controle)", async () => {
    serveCatalog(
      Array.from({ length: 102 }, (_, index) => (index === 101 ? 3 : 0))
    );

    const checklist = await checklistOnceSettled();

    expect(checklist).toEqual({
      data: { firstProductId: "product-0", hasStock: true },
      status: "ready",
    });
  });

  it("102 variantes e nenhuma com estoque: o passo continua por fazer", async () => {
    serveCatalog(Array.from({ length: 102 }, () => 0));

    const checklist = await checklistOnceSettled();

    expect(checklist).toEqual({
      data: { firstProductId: "product-0", hasStock: false },
      status: "ready",
    });
  });
});

describe("o Início separa a recusa do servidor da falha do servidor", () => {
  const answered = (code: string, status: number) =>
    Object.assign(new Error(code), { code, status });

  it("FORBIDDEN: números com erro sem 'Tentar novamente' e a cópia do aparelho deixa de valer", async () => {
    serve(summary);
    calls.periodSummary.mockReset();
    calls.periodSummary.mockRejectedValue(answered("FORBIDDEN", 403));

    mounted = renderHook(() => useHome(ORG, "owner", ZONE));
    const { result } = mounted;
    await waitFor(() =>
      expect(result.current.state.figures.status).not.toBe("loading")
    );

    expect(result.current.state.figures).toEqual({
      retryable: false,
      status: "error",
    });
    expect(result.current.state.copyRefused).toBe(true);
  });

  it("BAD_REQUEST: números com erro sem 'Tentar novamente', e a cópia do aparelho continua valendo", async () => {
    serve(summary);
    calls.periodSummary.mockReset();
    calls.periodSummary.mockRejectedValue(answered("BAD_REQUEST", 400));

    mounted = renderHook(() => useHome(ORG, "owner", ZONE));
    const { result } = mounted;
    await waitFor(() =>
      expect(result.current.state.figures.status).not.toBe("loading")
    );

    expect(result.current.state.figures).toEqual({
      retryable: false,
      status: "error",
    });
    expect(result.current.state.copyRefused).toBe(false);
    expect(result.current.state.sessionRefused).toBe(false);
  });

  it("FORBIDDEN só na série do mapa: o mapa fica com erro sem 'Tentar novamente', a cópia do aparelho deixa de valer e os números ficam", async () => {
    serve(summary);
    calls.dailySales.mockReset();
    calls.dailySales.mockRejectedValue(answered("FORBIDDEN", 403));

    mounted = renderHook(() => useHome(ORG, "owner", ZONE));
    const { result } = mounted;
    await waitFor(() =>
      expect(result.current.state.rhythm.status).not.toBe("loading")
    );

    expect(result.current.state.rhythm).toEqual({
      retryable: false,
      status: "error",
    });
    expect(result.current.state.copyRefused).toBe(true);
    expect(result.current.state.figures.status).toBe("ready");
    expect(result.current.state.sessionRefused).toBe(false);
  });

  it("500 do servidor: erro com 'Tentar novamente' e a cópia do aparelho continua valendo", async () => {
    serve(summary);
    calls.periodSummary.mockReset();
    calls.periodSummary.mockRejectedValue(
      answered("INTERNAL_SERVER_ERROR", 500)
    );

    mounted = renderHook(() => useHome(ORG, "owner", ZONE));
    const { result } = mounted;
    await waitFor(() =>
      expect(result.current.state.figures.status).not.toBe("loading")
    );

    expect(result.current.state.figures).toEqual({
      retryable: true,
      status: "error",
    });
    expect(result.current.state.copyRefused).toBe(false);
  });
});
