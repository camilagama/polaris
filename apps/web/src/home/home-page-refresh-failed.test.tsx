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
const LATER = new Date("2026-10-23T15:10:00.000Z");
const DAY = 86_400_000;
const NOTICE =
  "Não foi possível atualizar. O que está na tela pode estar desatualizado.";

const shop = vi.hoisted(() => ({ id: "" }));

const net = vi.hoisted(() => ({
  online: true,
  workerAnswers: true,
}));

const period = vi.hoisted(() => ({
  chosen: false,
  error: null as string | null,
  isLoading: false,
  refreshes: 0,
  /** The figures of the period already read, which stay on the screen when reading them again fails. */
  source: null as unknown,
}));

const calls = {
  balances: vi.fn(),
  dailySales: vi.fn(),
  goals: vi.fn(),
  periodSummary: vi.fn(),
  saleList: vi.fn(),
  stockSettings: vi.fn(),
};

vi.mock("../lib/browser-connection", () => ({
  browserConnection: {
    isOnline: () => net.online,
    mayRetryRead: () => false,
  },
  useConnectionReturn: () => net.online,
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
    chosen: period.chosen,
    period: { from: "2026-09-01", to: "2026-09-30" },
    refresh: () => {
      period.refreshes += 1;
    },
    source: period.source,
    state: { error: period.error, isLoading: period.isLoading },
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
  KpiCards: ({
    figures,
  }: {
    figures: { month: { cards: { netSales: string } } };
  }) => <p>Vendas do mês {figures.month.cards.netSales}</p>,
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
  HomePeriodNotes: ({ note }: { note: React.ReactNode }) => note,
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

function summary(input: { from: string; to: string }, netSales: string) {
  return {
    cards: {
      items: 1,
      marginPercent: null,
      netSales,
      operatingResult: "0.00",
      salesCount: 1,
      ticket: netSales,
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
  };
}

const answered = (code: string, status: number) =>
  Object.assign(new Error(code), { code, status });
const serverDown = () => answered("INTERNAL_SERVER_ERROR", 500);

const sales = { current: "10.00" };

function serve() {
  calls.periodSummary.mockImplementation(
    (input: { from: string; to: string }) =>
      Promise.resolve(summary(input, sales.current))
  );
  calls.goals.mockResolvedValue({ goals: [] });
  calls.dailySales.mockRejectedValue(serverDown());
  calls.saleList.mockResolvedValue({ hasMore: false, sales: [{}] });
  calls.balances.mockResolvedValue({ entries: [], nextCursor: null });
  calls.stockSettings.mockResolvedValue({ lowStockThreshold: null });
}

function fail(error: () => Error = serverDown) {
  for (const call of [calls.periodSummary, calls.goals, calls.balances]) {
    call.mockImplementation(() => Promise.reject(error()));
  }
}

const notices = () => screen.queryAllByText(NOTICE);
const retry = () =>
  screen.getByRole("button", { name: "Tentar novamente" }) as HTMLElement;
const title = () => screen.getByRole("heading", { level: 1, name: "Início" });
const refreshButton = () =>
  screen.getAllByRole("button", { name: "Atualizar" })[0] as HTMLElement;
const sold = (value: string) => screen.queryByText(`Vendas do mês ${value}`);
const settled = () =>
  act(() => new Promise<void>((done) => queueMicrotask(done)));

async function opened() {
  const view = render(<HomePage />);
  await waitFor(() => expect(sold("10.00")).toBeTruthy());
  await waitFor(() => expect(calls.goals).toHaveBeenCalled());
  await settled();
  return view;
}

/** The read of the tap is over; with the session refused the button is gone. */
async function idle() {
  await waitFor(() =>
    expect(
      screen
        .queryAllByRole("button", { name: "Atualizar" })
        .some((button) => button.hasAttribute("aria-busy"))
    ).toBe(false)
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
  await settled();
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  for (const call of Object.values(calls)) {
    call.mockReset();
  }
  Object.assign(net, { online: true, workerAnswers: true });
  Object.assign(period, {
    chosen: false,
    error: null,
    isLoading: false,
    refreshes: 0,
    source: null,
  });
  sales.current = "10.00";
  shop.id = ORG;
  forgetLargeCatalog();
  window.sessionStorage.clear();
  clearPeriodSummaryCaches(window.localStorage);
  clearFirstSteps();
  serve();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Início: Atualizar que falha avisa", () => {
  it("os números ficam e o aviso aparece uma vez, de atenção", async () => {
    await opened();
    expect(notices()).toHaveLength(0);

    fail();
    await tapRefresh();

    expect(sold("10.00")).toBeTruthy();
    expect(notices()).toHaveLength(1);
    expect(
      screen.getAllByRole("button", { name: "Tentar novamente" })
    ).toHaveLength(1);
    const alert = notices()[0]?.closest("[data-slot=alert]");
    expect(alert?.getAttribute("role")).toBe("status");
  });

  it.each([
    ["a meta", () => calls.goals],
    ["o estoque", () => calls.balances],
    ["os números", () => calls.periodSummary],
  ])("só %s falhou: avisa", async (_name, call) => {
    await opened();
    call().mockImplementation(() => Promise.reject(serverDown()));

    await tapRefresh();

    expect(notices()).toHaveLength(1);
  });

  it("abrir com um bloco em erro não é atualização que falhou", async () => {
    calls.goals.mockRejectedValue(serverDown());
    await opened();

    await tapRefresh();

    expect(notices()).toHaveLength(0);
  });

  it("Tentar novamente que dá certo lê de novo e tira o aviso", async () => {
    await opened();
    fail();
    await tapRefresh();

    serve();
    sales.current = "25.00";
    fireEvent.click(retry());
    await idle();

    expect(sold("25.00")).toBeTruthy();
    expect(notices()).toHaveLength(0);
  });

  it("enquanto tenta de novo o aviso fica, desligado, e um toque não pede outra leitura", async () => {
    await opened();
    fail();
    await tapRefresh();

    calls.periodSummary.mockImplementation(() => new Promise(() => undefined));
    fireEvent.click(retry());
    const before = calls.periodSummary.mock.calls.length;
    fireEvent.click(retry());

    expect(retry().getAttribute("aria-disabled")).toBe("true");
    expect(calls.periodSummary.mock.calls.length).toBe(before);
    expect(notices()).toHaveLength(1);
  });

  it("outra falha depois de Tentar novamente mantém um aviso só", async () => {
    await opened();
    fail();
    await tapRefresh();

    fireEvent.click(retry());
    await idle();

    expect(notices()).toHaveLength(1);
  });

  it("releitura automática que falha não cria o aviso", async () => {
    await opened();
    vi.setSystemTime(LATER);
    fail();

    await automaticReread();

    expect(sold("10.00")).toBeTruthy();
    expect(notices()).toHaveLength(0);
  });

  it("releitura automática que dá certo tira o aviso", async () => {
    await opened();
    fail();
    await tapRefresh();

    serve();
    await automaticReread();

    await waitFor(() => expect(notices()).toHaveLength(0));
  });

  it("releitura automática que falha não tira o aviso de um número ainda velho", async () => {
    await opened();
    fail();
    await tapRefresh();

    await automaticReread();

    expect(notices()).toHaveLength(1);
  });

  it("a falha de um toque anterior não passa por cima da leitura que deu certo", async () => {
    await opened();
    let rejectOld: (error: Error) => void = () => undefined;
    calls.goals.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectOld = reject;
        })
    );
    await tapRefresh();
    await tapRefresh();

    await act(async () => {
      rejectOld(serverDown());
      await Promise.resolve();
    });

    expect(notices()).toHaveLength(0);
  });

  it("o aviso de uma loja não passa para a outra", async () => {
    const view = await opened();
    calls.balances.mockImplementation(() => Promise.reject(serverDown()));
    await tapRefresh();
    expect(notices()).toHaveLength(1);

    calls.balances.mockImplementation(() => new Promise(() => undefined));
    shop.id = "0199c2d0-0000-7000-8000-00000000a002";
    view.rerender(<HomePage />);

    await waitFor(() => expect(notices()).toHaveLength(0));
  });

  it("o foco no Tentar novamente vai para o título quando o aviso some", async () => {
    await opened();
    fail();
    await tapRefresh();
    const button = retry();
    button.focus();
    fireEvent.focus(button);

    serve();
    fireEvent.click(button);
    expect(document.activeElement).toBe(button);
    await idle();

    expect(notices()).toHaveLength(0);
    expect(document.activeElement).toBe(title());
  });

  it("não tira o foco de quem já foi para outro controle", async () => {
    await opened();
    fail();
    await tapRefresh();
    const button = retry();
    button.focus();
    fireEvent.focus(button);
    const other = screen.getByRole("link", { name: "Nova venda" });
    other.focus();
    fireEvent.blur(button);

    serve();
    await automaticReread();

    await waitFor(() => expect(notices()).toHaveLength(0));
    expect(document.activeElement).toBe(other);
  });
});

describe("Início: o que continua como era, sem aviso novo", () => {
  it("a recusa que chega depois tira o aviso do bloco que já estava marcado", async () => {
    await opened();
    calls.goals.mockImplementation(() => Promise.reject(serverDown()));
    await tapRefresh();
    expect(notices()).toHaveLength(1);

    calls.goals.mockImplementation(() =>
      Promise.reject(answered("FORBIDDEN", 403))
    );
    await tapRefresh();

    expect(notices()).toHaveLength(0);
  });

  it.each([
    ["sessão recusada", () => answered("UNAUTHORIZED", 401)],
    ["cópia recusada", () => answered("FORBIDDEN", 403)],
  ])("%s", async (_name, error) => {
    await opened();
    fail(error);

    await tapRefresh();

    expect(notices()).toHaveLength(0);
  });

  it("sem resposta nem do Worker (sem conexão)", async () => {
    await opened();
    net.workerAnswers = false;
    fail(() => new TypeError("Failed to fetch"));

    await tapRefresh();

    expect(notices()).toHaveLength(0);
  });

  it("a conexão cai depois do aviso: ele sai da tela", async () => {
    const view = await opened();
    fail();
    await tapRefresh();

    net.online = false;
    view.rerender(<HomePage />);

    expect(notices()).toHaveLength(0);
  });
});

describe("Início: com um período escolhido", () => {
  async function openedWithPeriod() {
    period.chosen = true;
    const view = render(<HomePage />);
    await waitFor(() => expect(calls.goals).toHaveBeenCalled());
    await waitFor(() =>
      expect(refreshButton().getAttribute("aria-busy")).toBeNull()
    );
    await waitFor(() => expect(calls.balances).toHaveBeenCalled());
    await settled();
    return view;
  }

  it("o período falhou e tem o aviso dele: o novo não se soma, e aparece quando aquele sai", async () => {
    const view = await openedWithPeriod();
    period.error = "Não foi possível carregar o resultado.";
    view.rerender(<HomePage />);
    fail();
    await tapRefresh();

    expect(notices()).toHaveLength(0);
    expect(period.refreshes).toBe(1);

    period.error = null;
    period.isLoading = true;
    view.rerender(<HomePage />);
    expect(notices()).toHaveLength(0);

    period.isLoading = false;
    view.rerender(<HomePage />);
    expect(notices()).toHaveLength(1);
  });

  it("o período lido antes falha de novo com os números dele na tela: só a linha dele fala", async () => {
    const view = await openedWithPeriod();
    const month = summary({ from: "2026-09-01", to: "2026-09-30" }, "7.00");
    period.source = {
      comparison: null,
      kind: "period",
      salesComparison: null,
      summary: month,
      today: "2026-10-23",
    };
    period.error = "Não foi possível carregar o resultado.";
    view.rerender(<HomePage />);
    fail();
    await tapRefresh();

    expect(screen.getByText(period.error)).toBeTruthy();
    expect(notices()).toHaveLength(0);
    expect(
      screen.getAllByRole("button", { name: "Tentar novamente" })
    ).toHaveLength(1);
  });

  it("o período foi lido e a página não: avisa, e Tentar novamente lê os dois", async () => {
    await openedWithPeriod();
    fail();
    await tapRefresh();
    expect(notices()).toHaveLength(1);

    serve();
    fireEvent.click(retry());
    await idle();

    expect(period.refreshes).toBe(2);
    expect(notices()).toHaveLength(0);
  });
});
