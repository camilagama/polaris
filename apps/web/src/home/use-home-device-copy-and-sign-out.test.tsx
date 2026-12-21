// @vitest-environment happy-dom
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFirstSteps, firstStepsMemory } from "../app-shell/first-steps";
import {
  clearPeriodSummaryCaches,
  HOME_COPY_KEY_PREFIX,
} from "../lib/period-summary-cache";
import { forgetLargeCatalog } from "./home-inventory";
import { useHome } from "./use-home";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const ZONE = "America/Sao_Paulo";
const FIRST_OPENING = new Date("2026-10-23T15:00:00.000Z");
const SERVER_AHEAD = new Date("2026-10-23T15:30:00.000Z");
const COPY_KEY = `${HOME_COPY_KEY_PREFIX}${ORG}`;
const DAY = 86_400_000;

const calls = {
  balances: vi.fn(),
  dailySales: vi.fn(),
  goals: vi.fn(),
  periodSummary: vi.fn(),
  saleList: vi.fn(),
};
let signingOut = false;

vi.mock("../offline/runtime/enabled", () => ({
  OFFLINE_RUNTIME_ENABLED: true,
}));
vi.mock("../lib/sign-out", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/sign-out")>()),
  isSigningOut: () => signingOut,
}));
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
  generatedAt: string,
  sold: boolean
) {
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
    generatedAt,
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

const oneVariant = {
  isDefaultVariant: true,
  listPrice: "10.00",
  movingAverageCost: "5.00",
  productId: "product-1",
  productName: "Produto 1",
  productStatus: "active",
  quantity: 3,
  sku: null,
  updatedAt: null,
  values: [],
  variantId: "variant-1",
  version: 0,
};

function serve({
  generatedAt = () => FIRST_OPENING.toISOString(),
  sold = true,
}: {
  generatedAt?: () => string;
  sold?: boolean;
} = {}) {
  calls.periodSummary.mockImplementation(
    (input: { from: string; to: string }) =>
      Promise.resolve(summary(input, generatedAt(), sold))
  );
  calls.goals.mockResolvedValue({ goals: [] });
  calls.dailySales.mockRejectedValue(new Error("series not under test"));
  calls.saleList.mockResolvedValue({ hasMore: false, sales: [] });
  calls.balances.mockResolvedValue({
    entries: sold ? [] : [oneVariant],
    nextCursor: null,
  });
}

const beforeReads = () =>
  calls.periodSummary.mock.calls.filter(
    ([input]) => (input as { topProducts?: number }).topProducts === undefined
  );

function storedCopy(): { before: { generatedAt: string } | null } | null {
  const raw = window.localStorage.getItem(COPY_KEY);
  return raw === null ? null : JSON.parse(raw);
}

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
    expect(result.current.state.checklist.status).not.toBe("loading");
  });
  return result.current;
}

beforeEach(() => {
  vi.useFakeTimers({ now: FIRST_OPENING, toFake: ["Date"] });
  for (const call of Object.values(calls)) {
    call.mockReset();
  }
  signingOut = false;
  forgetLargeCatalog();
  window.sessionStorage.clear();
  clearPeriodSummaryCaches(window.localStorage);
  clearFirstSteps();
  serve();
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("com o runtime offline ligado, o Início guarda a cópia do aparelho", () => {
  it("a primeira leitura grava a janela anterior na cópia do aparelho", async () => {
    await opened();

    expect(storedCopy()?.before?.generatedAt).toBe(FIRST_OPENING.toISOString());
  });
});

describe("“Sair” em andamento não deixa cópia nem passo para trás", () => {
  it("a janela anterior não fica na memória da página: a próxima abertura a lê de novo", async () => {
    signingOut = true;
    await opened();

    await opened();

    expect(beforeReads()).toHaveLength(2);
  });

  it("o rodapé do menu não ganha os passos da loja que nunca vendeu", async () => {
    signingOut = true;
    serve({ sold: false });

    await opened();

    expect(firstStepsMemory(ORG)).toBeNull();
  });

  it("sem “Sair” em andamento, a loja que nunca vendeu deixa os passos no rodapé", async () => {
    serve({ sold: false });

    await opened();

    expect(firstStepsMemory(ORG)).toBe("steps");
  });
});

describe("a virada do dia segue o relógio do servidor", () => {
  it("o aparelho 30 min atrás do servidor: a releitura da meia-noite da loja é agendada para daqui a 11 h 30", async () => {
    serve({ generatedAt: () => SERVER_AHEAD.toISOString() });
    const timers = vi.spyOn(window, "setTimeout");

    await opened();

    const delays = timers.mock.calls
      .map(([, delay]) => delay)
      .filter((delay): delay is number => (delay ?? 0) > 3_600_000);
    expect(delays).toHaveLength(1);
    expect(delays[0]).toBeGreaterThanOrEqual(11.5 * 3_600_000);
    expect(delays[0]).toBeLessThan(11.5 * 3_600_000 + 5000);
  });
});
