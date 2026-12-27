// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFirstSteps } from "../app-shell/first-steps";
import { clearPeriodSummaryCaches } from "../lib/period-summary-cache";
import { forgetLargeCatalog } from "./home-inventory";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const NOW = new Date("2026-10-23T15:00:00.000Z");
const DAY = 86_400_000;
const NOTICE =
  "Não foi possível atualizar. O que está na tela pode estar desatualizado.";
const STALE_TITLE = "Não deu para atualizar";

const calls = {
  balances: vi.fn(),
  dailySales: vi.fn(),
  goals: vi.fn(),
  periodSummary: vi.fn(),
  saleList: vi.fn(),
  stockSettings: vi.fn(),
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
    stockSettings: { get: (input: unknown) => calls.stockSettings(input) },
  },
}));
vi.mock("../offline/runtime/enabled", () => ({
  OFFLINE_RUNTIME_ENABLED: true,
}));
vi.mock("../offline/runtime/runtime-context", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../offline/runtime/runtime-context")
  >()),
  useOfflineRuntime: () => ({ context: () => ({ organizationId: ORG }) }),
  useRuntimeSnapshot: () => ({
    counts: { rejected: 0 },
    phase: "ready",
    sessionRefused: false,
  }),
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: ORG,
    organizations: [{ id: ORG }],
  }),
}));
vi.mock("./use-home-period", () => ({
  useHomePeriod: () => ({
    chosen: false,
    period: { from: "2026-10-01", to: "2026-10-23" },
    refresh: () => undefined,
    source: null,
    state: { error: null, isLoading: false },
    today: "2026-10-23",
  }),
}));
vi.mock("./use-first-steps-memory", () => ({
  useFirstStepsMemory: () => "sold",
}));
vi.mock("./closed-store-line", () => ({
  ClosedStoreLine: () => null,
  ReopenedNotice: () => null,
}));
vi.mock("./home-kpi-cards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-kpi-cards")>()),
  KpiCards: () => <p>Cartões</p>,
}));
vi.mock("./home-chart", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-chart")>()),
  ChartBlock: () => null,
}));
vi.mock("./home-figures", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-figures")>()),
  TopProductsBlock: () => null,
}));
vi.mock("./home-goal", () => ({
  GoalBlock: () => null,
  OfflineGoalBlock: () => null,
}));
vi.mock("./home-rhythm", () => ({ RhythmBlock: () => null }));
vi.mock("./home-period-row", () => ({
  HomePeriodNotes: () => null,
  HomePeriodPicker: () => null,
}));

const { HomePage } = await import("./home-page");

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

function summary(input: { from: string; to: string }) {
  return {
    cards: {
      items: 1,
      marginPercent: null,
      netSales: "10.00",
      operatingResult: "0.00",
      salesCount: 1,
      ticket: "10.00",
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
    daily: datesOf(input.from, input.to).map((date) => ({
      date,
      netSales: "0.00",
      salesCount: 0,
    })),
    generatedAt: NOW.toISOString(),
    period: { from: input.from, to: input.to },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 1,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 1,
    },
    topProducts: [],
  };
}

const down = () =>
  Promise.reject(
    Object.assign(new Error("INTERNAL_SERVER_ERROR"), {
      code: "INTERNAL_SERVER_ERROR",
      status: 500,
    })
  );

const settled = () =>
  act(() => new Promise<void>((done) => queueMicrotask(done)));
const refreshButton = () =>
  screen.getAllByRole("button", { name: "Atualizar" })[0] as HTMLElement;

async function tapRefresh() {
  fireEvent.click(refreshButton());
  await waitFor(() =>
    expect(refreshButton().getAttribute("aria-busy")).toBeNull()
  );
  await settled();
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  for (const call of Object.values(calls)) {
    call.mockReset();
  }
  calls.periodSummary.mockImplementation(
    (input: { from: string; to: string }) => Promise.resolve(summary(input))
  );
  calls.goals.mockResolvedValue({ goals: [] });
  calls.dailySales.mockImplementation(down);
  calls.saleList.mockResolvedValue({ hasMore: false, sales: [{}] });
  calls.balances.mockResolvedValue({ entries: [], nextCursor: null });
  calls.stockSettings.mockResolvedValue({ lowStockThreshold: null });
  window.history.replaceState(null, "", "/");
  forgetLargeCatalog();
  window.sessionStorage.clear();
  window.localStorage.clear();
  clearPeriodSummaryCaches(window.localStorage);
  clearFirstSteps();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Início: Atualizar que falha com a cópia do aparelho na tela", () => {
  it("os números falharam e a cópia está na tela: o aviso novo não se soma ao dela", async () => {
    render(<HomePage />);
    await waitFor(() => expect(screen.getByText("Cartões")).toBeTruthy());
    await waitFor(() => expect(calls.goals).toHaveBeenCalled());
    await settled();
    cleanup();
    calls.periodSummary.mockImplementation(down);
    render(<HomePage />);
    await waitFor(() => expect(screen.getByText(STALE_TITLE)).toBeTruthy());
    await settled();

    calls.goals.mockImplementation(down);
    await tapRefresh();

    expect(screen.getByText(STALE_TITLE)).toBeTruthy();
    expect(screen.queryByText(NOTICE)).toBeNull();
  });
});
