// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFirstSteps } from "../app-shell/first-steps";
import {
  clearPeriodSummaryCaches,
  TOP_PRODUCTS,
} from "../lib/period-summary-cache";
import { forgetLargeCatalog } from "./home-inventory";
import { useHome } from "./use-home";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const ZONE = "America/Sao_Paulo";
const FIRST_OPENING = new Date("2026-10-23T15:00:00.000Z");
const SAME_DAY_LATER = new Date("2026-10-23T18:00:00.000Z");
const NEXT_DAY = new Date("2026-10-24T15:00:00.000Z");
const DAY = 86_400_000;

const calls = {
  balances: vi.fn(),
  dailySales: vi.fn(),
  goals: vi.fn(),
  periodSummary: vi.fn(),
  saleList: vi.fn(),
};
let workerUp = true;
let serverNow = FIRST_OPENING;

function moveClock(to: Date) {
  serverNow = to;
  vi.setSystemTime(to);
}

vi.mock("../offline/runtime/enabled", () => ({
  OFFLINE_RUNTIME_ENABLED: false,
}));
vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => false },
  useConnectionReturn: () => true,
  workerAnswers: async () => workerUp,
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

function summary(period: { from: string; to: string }, generatedAt: string) {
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
    daily: datesOf(period.from, period.to).map((date) => ({
      date,
      netSales: "0.00",
      salesCount: 0,
    })),
    generatedAt,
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

interface Input {
  from: string;
  to: string;
  topProducts?: number;
}

const serverFault = () =>
  Object.assign(new Error("fault"), {
    code: "INTERNAL_SERVER_ERROR",
    status: 500,
  });

function serve() {
  calls.periodSummary.mockImplementation((input: Input) =>
    Promise.resolve(summary(input, serverNow.toISOString()))
  );
  calls.goals.mockResolvedValue({ goals: [] });
  calls.dailySales.mockRejectedValue(new Error("series not under test"));
  calls.saleList.mockResolvedValue({ hasMore: false, sales: [] });
  calls.balances.mockResolvedValue({ entries: [], nextCursor: null });
}

const inputs = () =>
  calls.periodSummary.mock.calls.map(([input]) => input as Input);
const monthReads = () =>
  inputs().filter((input) => input.topProducts !== undefined);
const beforeReads = () =>
  inputs().filter((input) => input.topProducts === undefined);

let mounted: ReturnType<typeof mount> | null = null;

function mount() {
  return renderHook(() => useHome(ORG, "owner", ZONE));
}

async function opened() {
  mounted?.unmount();
  mounted = mount();
  const { result } = mounted;
  await waitFor(() => {
    expect(result.current.state.figures.status).not.toBe("loading");
  });
  return result.current;
}

function figuresOf(home: Awaited<ReturnType<typeof opened>>) {
  const { figures } = home.state;
  if (figures.status !== "ready") {
    throw new Error(`figures ${figures.status}`);
  }
  return figures.data;
}

beforeEach(() => {
  vi.useFakeTimers({ now: FIRST_OPENING, toFake: ["Date"] });
  for (const call of Object.values(calls)) {
    call.mockReset();
  }
  workerUp = true;
  serverNow = FIRST_OPENING;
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

describe("o Início lê o mês com o ranking e a janela anterior sem ele", () => {
  it("o mês pede os mais vendidos; a janela anterior não", async () => {
    await opened();

    expect(monthReads()).toEqual([
      {
        from: "2026-10-01",
        organizationId: ORG,
        to: "2026-10-31",
        topProducts: TOP_PRODUCTS,
      },
    ]);
    expect(beforeReads()).toEqual([
      { from: "2026-09-01", organizationId: ORG, to: "2026-09-30" },
    ]);
  });
});

describe("a janela anterior do dia da loja não é lida de novo", () => {
  it("aberto de novo no mesmo dia, só o mês é lido e a janela guarda o carimbo da primeira leitura", async () => {
    const first = figuresOf(await opened());
    moveClock(SAME_DAY_LATER);

    const second = figuresOf(await opened());

    expect(monthReads()).toHaveLength(2);
    expect(beforeReads()).toHaveLength(1);
    expect(second.before.generatedAt).toBe(first.before.generatedAt);
    expect(second.month.generatedAt).toBe(SAME_DAY_LATER.toISOString());
  });

  it("o relógio do aparelho atrás do servidor: a cópia é do dia errado, a janela é lida de novo", async () => {
    await opened();
    calls.periodSummary.mockImplementation((input: Input) =>
      Promise.resolve(summary(input, NEXT_DAY.toISOString()))
    );

    const second = figuresOf(await opened());

    expect(second.today).toBe("2026-10-24");
    expect(beforeReads()).toHaveLength(2);
    expect(second.before.generatedAt).toBe(NEXT_DAY.toISOString());
  });

  it("“Atualizar” lê a janela anterior no servidor, mesmo com a cópia do dia", async () => {
    await opened();
    const home = await opened();
    expect(beforeReads()).toHaveLength(1);
    moveClock(SAME_DAY_LATER);

    act(() => home.reload());

    await waitFor(() => {
      expect(beforeReads()).toHaveLength(2);
      expect(monthReads()).toHaveLength(3);
    });
  });

  it("“Tentar novamente” dos números lê a janela anterior no servidor, mesmo com a cópia do dia", async () => {
    await opened();
    calls.periodSummary.mockImplementation((input: Input) =>
      input.topProducts === undefined
        ? Promise.resolve(summary(input, serverNow.toISOString()))
        : Promise.reject(serverFault())
    );
    const home = await opened();
    expect(home.state.figures.status).toBe("error");
    expect(beforeReads()).toHaveLength(1);
    serve();

    act(() => home.retryFigures());

    await waitFor(() => {
      expect(beforeReads()).toHaveLength(2);
    });
  });
});

describe("leitura sem resposta: o Worker responde ou não", () => {
  const noAnswer = () => new TypeError("Failed to fetch");

  it("com o Worker respondendo, a falha é um erro do bloco, que pode tentar de novo", async () => {
    calls.periodSummary.mockRejectedValue(noAnswer());

    const home = await opened();

    expect(home.state.figures).toEqual({ retryable: true, status: "error" });
  });

  it("com o Worker também sem resposta é falta de conexão: o bloco não vira erro", async () => {
    workerUp = false;
    calls.periodSummary.mockRejectedValue(noAnswer());
    mounted = mount();
    const { result } = mounted;
    await waitFor(() => {
      expect(calls.periodSummary).toHaveBeenCalled();
    });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(result.current.state.figures).toEqual({ status: "loading" });
  });
});
