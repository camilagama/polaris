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
import {
  clearFirstSteps,
  rememberedFirstSteps,
} from "../app-shell/first-steps";
import { clearPeriodSummaryCaches } from "../lib/period-summary-cache";
import { forgetLargeCatalog } from "./home-inventory";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const OTHER = "0199c2d0-0000-7000-8000-00000000a002";
const PRODUCT = "0199c2d0-0000-7000-8000-00000000b001";
const NOW = new Date("2026-10-23T15:00:00.000Z");
const DAY = 86_400_000;
const NOTICE =
  "Não foi possível atualizar. O que está na tela pode estar desatualizado.";
const LOW = "2 variantes com saldo baixo";
const ANY_LOW = /com saldo baixo/;

const shop = vi.hoisted(() => ({ id: "" }));
const net = vi.hoisted(() => ({ workerAnswers: true }));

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
  workerAnswers: async () => net.workerAnswers,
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

const sold: { count: number } = { count: 1 };

function summary(input: { from: string; to: string }) {
  return {
    cards: {
      items: sold.count,
      marginPercent: null,
      netSales: "0.00",
      operatingResult: "0.00",
      salesCount: sold.count,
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
      itemLines: sold.count,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: sold.count,
    },
  };
}

const answered = (code: string, status: number) =>
  Object.assign(new Error(code), { code, status });
const serverDown = () => answered("INTERNAL_SERVER_ERROR", 500);
const down = () => Promise.reject(serverDown());

const variant = (quantity: number) => ({
  movingAverageCost: "1.00",
  productId: PRODUCT,
  productStatus: "active",
  quantity,
});

interface ListInput {
  limit: number;
  stock?: string;
}

/** A catalog that fits the wide list: two variants at or under the limit of 3. */
function serveBalances(input: ListInput) {
  return Promise.resolve({
    entries: [variant(1), variant(2), variant(9)],
    nextCursor: input.limit === 1 ? "next" : null,
  });
}

/** A catalog of more than one page: the count of "Baixo" comes from the filtered list. */
function serveLargeBalances(input: ListInput) {
  if (input.stock === "low") {
    return Promise.resolve({
      entries: [variant(1), variant(2)],
      nextCursor: null,
    });
  }
  if (input.stock === "without_stock") {
    return Promise.resolve({ entries: [], nextCursor: null });
  }
  return Promise.resolve({ entries: [variant(9)], nextCursor: "next" });
}

function serve() {
  calls.periodSummary.mockImplementation(
    (input: { from: string; to: string }) => Promise.resolve(summary(input))
  );
  calls.goals.mockResolvedValue({ goals: [] });
  calls.dailySales.mockImplementation(down);
  calls.saleList.mockResolvedValue({
    hasMore: false,
    sales: sold.count ? [{}] : [],
  });
  calls.balances.mockImplementation(serveBalances);
  calls.stockSettings.mockResolvedValue({ lowStockThreshold: 3 });
}

const notices = () => screen.queryAllByText(NOTICE);
const lowLine = () => screen.queryByText(LOW);
const steps = () => screen.queryByText("Primeiros passos");
/** What the block says: the steps, the count done and the way to the next one. */
const stepsText = () =>
  screen.queryByRole("region", { name: "Primeiros passos" })?.textContent ?? "";
const settled = () =>
  act(() => new Promise<void>((done) => queueMicrotask(done)));
const refreshButton = () =>
  screen.getAllByRole("button", { name: "Atualizar" })[0] as HTMLElement;

async function idle() {
  await waitFor(() =>
    expect(refreshButton().getAttribute("aria-busy")).toBeNull()
  );
  await settled();
}

async function tapRefresh() {
  fireEvent.click(refreshButton());
  await idle();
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
  await waitFor(() => expect(lowLine()).toBeTruthy());
  await waitFor(() => expect(screen.getByText("Cartões")).toBeTruthy());
  await settled();
  return view;
}

async function openedWithSteps() {
  sold.count = 0;
  serve();
  const view = render(<HomePage />);
  await waitFor(() => expect(steps()).toBeTruthy());
  await settled();
  return view;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  for (const call of Object.values(calls)) {
    call.mockReset();
  }
  shop.id = ORG;
  sold.count = 1;
  net.workerAnswers = true;
  window.history.replaceState(null, "", "/");
  forgetLargeCatalog();
  window.sessionStorage.clear();
  window.localStorage.clear();
  clearPeriodSummaryCaches(window.localStorage);
  clearFirstSteps();
  serve();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Início: Primeiros passos na releitura que falha", () => {
  it("números que falham: a lista fica com os mesmos passos e o aviso aparece uma vez", async () => {
    await openedWithSteps();
    const before = stepsText();
    const done = rememberedFirstSteps(ORG);
    calls.periodSummary.mockImplementation(down);

    await tapRefresh();

    expect(before).toContain("Primeiros passos");
    expect(before).toContain("Cadastrar o 1º produto");
    expect(stepsText()).toBe(before);
    expect(notices()).toHaveLength(1);
    expect(rememberedFirstSteps(ORG)).toBe(done);
  });

  it("só a leitura da lista falha: a lista fica, em silêncio", async () => {
    await openedWithSteps();
    const before = stepsText();
    calls.saleList.mockImplementation(down);

    await tapRefresh();

    expect(calls.saleList).toHaveBeenCalledTimes(2);
    expect(stepsText()).toBe(before);
    expect(notices()).toHaveLength(0);
  });

  it("releitura automática com os números falhando: a lista fica, sem aviso", async () => {
    await openedWithSteps();
    const before = stepsText();
    calls.periodSummary.mockImplementation(down);

    await automaticReread();

    expect(stepsText()).toBe(before);
    expect(notices()).toHaveLength(0);
  });

  it("a venda contada na releitura tira a lista", async () => {
    await openedWithSteps();
    sold.count = 1;
    serve();

    await tapRefresh();

    expect(steps()).toBeNull();
    expect(screen.getByText("Cartões")).toBeTruthy();
  });

  it("a primeira leitura da lista ainda no ar e a releitura sem números: o esqueleto não fica preso", async () => {
    sold.count = 0;
    serve();
    calls.saleList.mockImplementation(() => new Promise(() => undefined));
    render(<HomePage />);
    await waitFor(() => expect(calls.saleList).toHaveBeenCalled());
    await settled();
    expect(screen.getByText("Carregando os primeiros passos…")).toBeTruthy();

    calls.periodSummary.mockImplementation(down);
    await automaticReread();

    await waitFor(() =>
      expect(screen.queryByText("Carregando os primeiros passos…")).toBeNull()
    );
  });
});

describe("Início: a linha de saldo baixo na releitura que falha", () => {
  it("só o limite falha no Atualizar: a linha fica e o aviso aparece", async () => {
    await openedWithLine();
    calls.stockSettings.mockImplementation(down);

    await tapRefresh();

    expect(lowLine()).toBeTruthy();
    expect(notices()).toHaveLength(1);
    expect(calls.stockSettings).toHaveBeenCalledTimes(2);
  });

  it("só a lista filtrada falha, em catálogo de mais de uma página: a linha fica, o resto entra novo e o aviso aparece", async () => {
    calls.balances.mockImplementation(serveLargeBalances);
    await openedWithLine();
    calls.balances.mockImplementation((input: ListInput) => {
      if (input.stock === "low") {
        return down();
      }
      return input.stock === "without_stock"
        ? Promise.resolve({ entries: [variant(0)], nextCursor: null })
        : serveLargeBalances(input);
    });

    await tapRefresh();

    expect(lowLine()).toBeTruthy();
    expect(screen.getByText("1 variante sem saldo")).toBeTruthy();
    expect(notices()).toHaveLength(1);
  });

  it.each([
    ["aviso desligado", () => null],
    ["nada baixo", () => 1],
  ])(
    "depois da falha, a releitura que dá certo com %s tira a linha e o aviso",
    async (name, threshold) => {
      await openedWithLine();
      calls.stockSettings.mockImplementation(down);
      await tapRefresh();

      if (name === "nada baixo") {
        calls.balances.mockResolvedValue({
          entries: [variant(9)],
          nextCursor: null,
        });
      }
      calls.stockSettings.mockResolvedValue({
        lowStockThreshold: threshold(),
      });
      await tapRefresh();

      expect(lowLine()).toBeNull();
      expect(notices()).toHaveLength(0);
    }
  );

  it("na abertura a falha do limite segue sem linha e sem aviso", async () => {
    calls.stockSettings.mockImplementation(down);
    render(<HomePage />);
    await waitFor(() => expect(screen.getByText("Cartões")).toBeTruthy());
    await settled();

    expect(lowLine()).toBeNull();
    expect(notices()).toHaveLength(0);
  });

  it("a abertura falhou e o Atualizar falha também: nem linha nem aviso", async () => {
    calls.stockSettings.mockImplementation(down);
    render(<HomePage />);
    await waitFor(() => expect(screen.getByText("Cartões")).toBeTruthy());
    await settled();

    await tapRefresh();

    expect(lowLine()).toBeNull();
    expect(notices()).toHaveLength(0);
  });

  it("nada baixo na abertura: a falha do limite no Atualizar não cria aviso", async () => {
    calls.stockSettings.mockResolvedValue({ lowStockThreshold: 0 });
    render(<HomePage />);
    await waitFor(() => expect(screen.getByText("Cartões")).toBeTruthy());
    await settled();
    calls.stockSettings.mockImplementation(down);

    await tapRefresh();

    expect(calls.stockSettings).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(ANY_LOW)).toBeNull();
    expect(notices()).toHaveLength(0);
  });

  it("releitura automática que falha: a linha fica, sem aviso", async () => {
    await openedWithLine();
    calls.stockSettings.mockImplementation(down);

    await automaticReread();

    expect(calls.stockSettings).toHaveBeenCalledTimes(2);
    expect(lowLine()).toBeTruthy();
    expect(notices()).toHaveLength(0);
  });

  it("releitura automática que falha não tira o aviso da linha ainda velha", async () => {
    await openedWithLine();
    calls.stockSettings.mockImplementation(down);
    await tapRefresh();

    await automaticReread();

    expect(lowLine()).toBeTruthy();
    expect(notices()).toHaveLength(1);
  });

  it("recusa de permissão: a linha sai, sem aviso", async () => {
    await openedWithLine();
    calls.stockSettings.mockImplementation(() =>
      Promise.reject(answered("FORBIDDEN", 403))
    );

    await tapRefresh();

    expect(lowLine()).toBeNull();
    expect(notices()).toHaveLength(0);
  });

  it("sem resposta nem do Worker: a linha fica e o aviso não aparece", async () => {
    await openedWithLine();
    net.workerAnswers = false;
    calls.stockSettings.mockImplementation(() =>
      Promise.reject(new TypeError("Failed to fetch"))
    );

    await tapRefresh();

    expect(lowLine()).toBeTruthy();
    expect(notices()).toHaveLength(0);
  });

  it("o Tentar novamente dos números com o limite falhando não tira a linha", async () => {
    calls.periodSummary.mockImplementation(down);
    render(<HomePage />);
    await waitFor(() => expect(lowLine()).toBeTruthy());
    serve();
    calls.stockSettings.mockImplementation(down);

    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() => expect(screen.getByText("Cartões")).toBeTruthy());
    await settled();

    expect(lowLine()).toBeTruthy();
    expect(notices()).toHaveLength(0);
  });

  it("o bloco do estoque que foi para erro leva a linha: ela não volta numa releitura", async () => {
    calls.periodSummary.mockImplementation(down);
    render(<HomePage />);
    await waitFor(() => expect(lowLine()).toBeTruthy());
    serve();
    calls.balances.mockImplementation(down);
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() =>
      expect(
        screen.getByText("Avisos do estoque indisponíveis agora.")
      ).toBeTruthy()
    );

    calls.balances.mockImplementation(serveBalances);
    calls.stockSettings.mockImplementation(down);
    await tapRefresh();

    expect(
      screen.queryByText("Avisos do estoque indisponíveis agora.")
    ).toBeNull();
    expect(lowLine()).toBeNull();
  });

  it("outra loja: a linha da anterior não passa", async () => {
    const view = await openedWithLine();
    calls.stockSettings.mockImplementation(down);
    shop.id = OTHER;

    view.rerender(<HomePage />);
    await waitFor(() => expect(calls.stockSettings).toHaveBeenCalledTimes(2));
    await act(() => new Promise<void>((done) => setTimeout(done, 0)));

    expect(lowLine()).toBeNull();
    expect(notices()).toHaveLength(0);
  });
});

describe("Início: o mapa entre os blocos que avisam", () => {
  it("só a série do dia, sem cópia guardada, falha no Atualizar: avisa", async () => {
    calls.dailySales.mockImplementation(
      (input: { from: string; to: string }) => {
        const days = datesOf(input.from, input.to);
        return Promise.resolve({
          count: days.map(() => 0),
          from: input.from,
          net: days.map(() => "0.00"),
        });
      }
    );
    await openedWithLine();
    await waitFor(() => expect(calls.dailySales).toHaveBeenCalledTimes(1));
    await settled();
    clearPeriodSummaryCaches(window.localStorage);
    calls.dailySales.mockImplementation(down);

    await tapRefresh();

    expect(calls.dailySales).toHaveBeenCalledTimes(2);
    expect(notices()).toHaveLength(1);
  });
});
