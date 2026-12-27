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
const OTHER = "0199c2d0-0000-7000-8000-00000000a002";
const PRODUCT = "0199c2d0-0000-7000-8000-00000000b001";
const NOW = new Date("2026-10-23T15:00:00.000Z");
const DAY = 86_400_000;
const NOTICE =
  "Não foi possível atualizar. O que está na tela pode estar desatualizado.";
const NO_COST = "2 variantes sem custo";
const ANY_NO_COST = /sem custo/;
const NONE_IN_STOCK = "1 variante sem saldo";

const shop = vi.hoisted(() => ({ id: "" }));

const calls = {
  balances: vi.fn(),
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
      dailySales: () => Promise.reject(new Error("unused")),
      periodSummary: (input: unknown) => calls.periodSummary(input),
    },
    sale: { list: (input: unknown) => calls.saleList(input) },
    stockSettings: { get: (input: unknown) => calls.stockSettings(input) },
  },
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: shop.id,
    organizations: [{ id: shop.id }],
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

/** The month's item lines sold with no known cost. */
const soldWithoutCost = { lines: 1 };

function summary(input: { from: string; to: string }) {
  return {
    cards: {
      items: 1,
      marginPercent: null,
      netSales: "0.00",
      operatingResult: "0.00",
      salesCount: 1,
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
      itemLinesWithUnknownCost: soldWithoutCost.lines,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 1,
    },
  };
}

const answered = (code: string, status: number) =>
  Object.assign(new Error(code), { code, status });
const down = () => Promise.reject(answered("INTERNAL_SERVER_ERROR", 500));

const refused = () => Promise.reject(answered("FORBIDDEN", 403));

const variant = (quantity: number, cost: string | null = "1.00") => ({
  movingAverageCost: cost,
  productId: PRODUCT,
  productStatus: "active",
  quantity,
});

interface ListInput {
  cost?: string;
  limit: number;
  stock?: string;
}

/** A catalog that fits the wide list: `unknown` variants with no cost and `empty` with no stock. */
const wideCatalog =
  (unknown: number, empty = 0) =>
  () =>
    Promise.resolve({
      entries: [
        ...Array.from({ length: unknown }, () => variant(9, null)),
        ...Array.from({ length: empty }, () => variant(0)),
        variant(9),
      ],
      nextCursor: null,
    });

/** A catalog of more than one page: each line comes from its filtered list. */
const largeCatalog =
  (unknown: number, empty = 0) =>
  (input: ListInput) => {
    if (input.cost === "unknown") {
      return Promise.resolve({
        entries: Array.from({ length: unknown }, () => variant(9, null)),
        nextCursor: null,
      });
    }
    if (input.stock === "without_stock") {
      return Promise.resolve({
        entries: Array.from({ length: empty }, () => variant(0)),
        nextCursor: null,
      });
    }
    return Promise.resolve({ entries: [variant(9)], nextCursor: "next" });
  };

const unknownCostReads = () =>
  calls.balances.mock.calls.filter(
    ([input]) => (input as ListInput).cost === "unknown"
  ).length;

function serveNumbers() {
  calls.periodSummary.mockImplementation(
    (input: { from: string; to: string }) => Promise.resolve(summary(input))
  );
}

const notices = () => screen.queryAllByText(NOTICE);
const costLine = () => screen.queryByText(NO_COST);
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

/** The page comes back from the browser's history: a read nobody asked for. */
async function automaticReread() {
  const before = calls.periodSummary.mock.calls.length;
  const event = new Event("pageshow");
  Object.defineProperty(event, "persisted", { value: true });
  act(() => {
    window.dispatchEvent(event);
  });
  await waitFor(() =>
    expect(calls.periodSummary.mock.calls.length).toBeGreaterThan(before)
  );
  await act(() => new Promise<void>((done) => setTimeout(done, 0)));
}

async function openedWithLine() {
  const view = render(<HomePage />);
  await waitFor(() => expect(costLine()).toBeTruthy());
  await waitFor(() => expect(screen.getByText("Cartões")).toBeTruthy());
  await settled();
  return view;
}

async function openedWithNumbersDown() {
  calls.periodSummary.mockImplementation(down);
  render(<HomePage />);
  await waitFor(() => expect(screen.getByText(NONE_IN_STOCK)).toBeTruthy());
  await settled();
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  for (const call of Object.values(calls)) {
    call.mockReset();
  }
  shop.id = ORG;
  soldWithoutCost.lines = 1;
  window.history.replaceState(null, "", "/");
  forgetLargeCatalog();
  window.sessionStorage.clear();
  window.localStorage.clear();
  clearPeriodSummaryCaches(window.localStorage);
  clearFirstSteps();
  serveNumbers();
  calls.goals.mockResolvedValue({ goals: [] });
  calls.saleList.mockResolvedValue({ hasMore: false, sales: [{}] });
  calls.balances.mockImplementation(wideCatalog(2));
  calls.stockSettings.mockResolvedValue({ lowStockThreshold: null });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe.each([
  ["catálogo de uma página", wideCatalog],
  ["catálogo de mais de uma página", largeCatalog],
])("Início: a linha sem custo na releitura, %s", (_name, catalog) => {
  beforeEach(() => {
    calls.balances.mockImplementation(catalog(2));
  });

  it("números que falham no Atualizar: a linha fica, sem saldo vem novo e o aviso aparece uma vez", async () => {
    await openedWithLine();
    expect(screen.queryByText(NONE_IN_STOCK)).toBeNull();
    calls.periodSummary.mockImplementation(down);
    calls.balances.mockImplementation(catalog(3, 1));

    await tapRefresh();

    expect(costLine()).toBeTruthy();
    expect(screen.getByText(NONE_IN_STOCK)).toBeTruthy();
    expect(notices()).toHaveLength(1);
  });

  it("depois da falha, a releitura boa sem venda sem custo tira a linha e o aviso", async () => {
    await openedWithLine();
    calls.periodSummary.mockImplementation(down);
    await tapRefresh();
    expect(costLine()).toBeTruthy();
    expect(notices()).toHaveLength(1);
    soldWithoutCost.lines = 0;
    serveNumbers();

    await tapRefresh();

    expect(screen.queryByText(ANY_NO_COST)).toBeNull();
    expect(notices()).toHaveLength(0);
  });

  it("na abertura com os números falhando não há linha, nem depois de um Atualizar que falha", async () => {
    calls.balances.mockImplementation(catalog(2, 1));
    await openedWithNumbersDown();

    expect(screen.queryByText(ANY_NO_COST)).toBeNull();

    await tapRefresh();

    expect(screen.queryByText(ANY_NO_COST)).toBeNull();
  });

  it("releitura automática que falha: a linha fica, sem aviso", async () => {
    await openedWithLine();
    calls.periodSummary.mockImplementation(down);
    calls.balances.mockImplementation(catalog(3, 1));

    await automaticReread();

    await waitFor(() => expect(screen.getByText(NONE_IN_STOCK)).toBeTruthy());
    expect(costLine()).toBeTruthy();
    expect(notices()).toHaveLength(0);
  });

  it("recusa de permissão nos números: a linha sai, a falha seguinte não a repõe e a leitura boa a traz", async () => {
    await openedWithLine();
    calls.periodSummary.mockImplementation(refused);
    calls.balances.mockImplementation(catalog(2, 1));

    await tapRefresh();

    expect(screen.getByText(NONE_IN_STOCK)).toBeTruthy();
    expect(screen.queryByText(ANY_NO_COST)).toBeNull();

    calls.periodSummary.mockImplementation(down);
    await tapRefresh();

    expect(screen.queryByText(ANY_NO_COST)).toBeNull();

    serveNumbers();
    await tapRefresh();

    expect(costLine()).toBeTruthy();
  });

  it("recusa com o estoque fora do ar: quando ele volta com os números falhando, a linha recusada não volta", async () => {
    await openedWithLine();
    calls.periodSummary.mockImplementation(refused);
    calls.balances.mockImplementation(down);
    await tapRefresh();

    calls.periodSummary.mockImplementation(down);
    calls.balances.mockImplementation(catalog(2, 1));
    await tapRefresh();

    expect(screen.getByText(NONE_IN_STOCK)).toBeTruthy();
    expect(screen.queryByText(ANY_NO_COST)).toBeNull();
  });

  it("outra loja com o estoque ainda no ar e os números falhando: nada da anterior", async () => {
    const view = await openedWithLine();
    calls.balances.mockImplementation(() => new Promise(() => undefined));
    const reads = calls.periodSummary.mock.calls.length;
    shop.id = OTHER;
    view.rerender(<HomePage />);
    await waitFor(() =>
      expect(calls.periodSummary.mock.calls.length).toBeGreaterThan(reads)
    );
    await act(() => new Promise<void>((done) => setTimeout(done, 0)));
    calls.periodSummary.mockImplementation(down);
    calls.balances.mockImplementation(catalog(2, 1));

    await tapRefresh();

    expect(screen.getByText(NONE_IN_STOCK)).toBeTruthy();
    expect(screen.queryByText(ANY_NO_COST)).toBeNull();
  });
});

describe("Início: a linha sem custo, o que a lista já diz", () => {
  it("nenhuma variante sem custo na lista do catálogo inteiro: a linha sai, mesmo sem os números", async () => {
    await openedWithLine();
    calls.periodSummary.mockImplementation(down);
    calls.balances.mockImplementation(wideCatalog(0, 1));

    await tapRefresh();

    expect(screen.getByText(NONE_IN_STOCK)).toBeTruthy();
    expect(screen.queryByText(ANY_NO_COST)).toBeNull();

    calls.balances.mockImplementation(wideCatalog(2, 1));
    await tapRefresh();

    expect(screen.queryByText(ANY_NO_COST)).toBeNull();
  });

  it("em catálogo de mais de uma página, os números falhando não pedem a lista sem custo", async () => {
    calls.balances.mockImplementation(largeCatalog(2));
    await openedWithLine();
    const before = unknownCostReads();
    calls.periodSummary.mockImplementation(down);

    await tapRefresh();

    expect(unknownCostReads()).toBe(before);
    expect(costLine()).toBeTruthy();
  });
});
