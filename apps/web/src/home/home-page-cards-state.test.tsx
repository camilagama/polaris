// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FirstStepsMemory } from "./use-first-steps-memory";
import type { HomeState } from "./use-home";

const store = vi.hoisted(
  (): {
    copy: unknown;
    memory: unknown;
    online: boolean;
    state: unknown;
  } => ({ copy: null, memory: "sold", online: true, state: null })
);

const TODAY = "2026-10-23";

vi.mock("./use-home", async (importOriginal) => {
  const original = await importOriginal<typeof import("./use-home")>();
  const nothing = () => undefined;
  return {
    ...original,
    useHome: () => ({
      online: store.online,
      reads: { goals: false, inventory: true, report: true },
      reload: nothing,
      reloading: false,
      retryFigures: nothing,
      retryGoals: nothing,
      retryRhythm: nothing,
      serverNow: () => Date.UTC(2026, 9, 23, 15),
      state: store.state as HomeState,
    }),
  };
});

vi.mock("./home-copy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-copy")>()),
  offlineHome: () => store.copy,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
    organizations: [{ id: "org-a" }],
  }),
}));
vi.mock("./use-home-period", () => ({
  useHomePeriod: () => ({
    chosen: false,
    period: { from: "2026-10-01", to: TODAY },
    refresh: () => undefined,
    source: null,
    state: { isLoading: false },
    today: TODAY,
  }),
}));
vi.mock("./use-first-steps-memory", () => ({
  useFirstStepsMemory: () => store.memory as FirstStepsMemory,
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
  ChartBlock: () => <p>Gráfico</p>,
}));
vi.mock("./home-period-row", () => ({
  HomePeriodNotes: () => null,
  HomePeriodPicker: () => null,
}));

const { HomePage } = await import("./home-page");

const HIDDEN = { status: "hidden" } as const;
const LOADING = { status: "loading" } as const;
const NUMBERS_ERROR = "Não foi possível carregar os números da loja.";

const FIGURES = {
  data: {
    before: { cards: { salesCount: 2 }, daily: [] },
    month: {
      cards: { salesCount: 3 },
      daily: [],
      generatedAt: "2026-10-23T15:00:00.000Z",
      quality: { itemLinesWithUnknownCost: 0, salesCount: 3 },
      topProducts: [],
    },
    today: TODAY,
  },
  status: "ready",
} as const;

function stateOf(overrides: Record<string, unknown> = {}): HomeState {
  return {
    checklist: HIDDEN,
    copyRefused: false,
    figures: FIGURES,
    goals: HIDDEN,
    rhythm: HIDDEN,
    sessionRefused: false,
    stock: HIDDEN,
    ...overrides,
  } as unknown as HomeState;
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-10-23T15:00:00.000Z"),
    toFake: ["Date"],
  });
  store.copy = null;
  store.memory = "sold";
  store.online = true;
  store.state = stateOf();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Início, o lugar dos cartões", () => {
  it("com os números lidos e o estoque ainda em leitura, espera os dois juntos", () => {
    store.state = stateOf({ stock: LOADING });
    render(<HomePage />);
    expect(screen.getByText("Carregando os números…")).toBeTruthy();
    expect(screen.queryByText("Cartões")).toBeNull();
  });

  it("sem a memória da aba, o esqueleto é o dos números", () => {
    store.memory = null;
    store.state = stateOf({ figures: LOADING });
    render(<HomePage />);
    expect(screen.getByText("Carregando os números…")).toBeTruthy();
    expect(screen.queryByText("Carregando os primeiros passos…")).toBeNull();
  });

  it("com a memória de uma loja nos primeiros passos, o esqueleto é o deles", () => {
    store.memory = "steps";
    store.state = stateOf({ figures: LOADING });
    render(<HomePage />);
    expect(screen.getByText("Carregando os primeiros passos…")).toBeTruthy();
    expect(screen.queryByText("Carregando os números…")).toBeNull();
  });

  it("o erro que não passa sozinho não oferece Tentar novamente", () => {
    store.state = stateOf({
      figures: { retryable: false, status: "error" },
    });
    render(<HomePage />);
    expect(screen.getByText(NUMBERS_ERROR)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
  });
});

describe("Início, Mais vendidos", () => {
  it("o mês sem venda e sem ranking lido mantém o bloco, que diz que não vendeu", () => {
    const { topProducts: _ranking, ...month } = FIGURES.data.month;
    store.state = stateOf({
      figures: {
        ...FIGURES,
        data: {
          ...FIGURES.data,
          month: {
            ...month,
            cards: { salesCount: 0 },
            quality: { itemLinesWithUnknownCost: 0, salesCount: 0 },
          },
        },
      },
    });
    render(<HomePage />);
    expect(screen.getByText("Mais vendidos do mês")).toBeTruthy();
    expect(screen.getByText("Sem vendas no período.")).toBeTruthy();
  });

  it("sem conexão e sem cópia, o bloco fica no lugar sem link para outra tela", () => {
    store.copy = {
      figures: null,
      goal: { kind: "online-only" },
      rhythm: null,
    };
    store.online = false;
    render(<HomePage />);
    expect(screen.getByText("Mais vendidos do mês")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Ver os produtos" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Ver o resultado" })).toBeNull();
  });
});
