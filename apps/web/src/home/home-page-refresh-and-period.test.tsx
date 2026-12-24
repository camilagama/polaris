// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeriodPreset } from "../dashboard/result-period";
import type { HomeState } from "./use-home";

const store = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const box: {
    copy: unknown;
    online: boolean;
    periodRefreshes: number;
    periodState: unknown;
    reloading: boolean;
    reloads: number;
    state: unknown;
    version: number;
  } = {
    copy: null,
    online: true,
    periodRefreshes: 0,
    periodState: null,
    reloading: false,
    reloads: 0,
    state: null,
    version: 0,
  };
  return {
    box,
    set(next: Partial<typeof box>) {
      Object.assign(box, next, { version: box.version + 1 });
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => box.version,
  };
});

const TODAY = "2026-10-23";
const LAST_MONTH = { from: "2026-09-01", to: "2026-09-30" };

vi.mock("./use-home", async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  const original = await importOriginal<typeof import("./use-home")>();
  const nothing = () => undefined;
  const reload = () => {
    store.box.reloads += 1;
  };
  return {
    ...original,
    useHome: () => {
      useSyncExternalStore(store.subscribe, store.version);
      return {
        online: store.box.online,
        reads: { goals: false, inventory: false, report: true },
        reload,
        reloading: store.box.reloading,
        retryFigures: nothing,
        retryGoals: nothing,
        retryRhythm: nothing,
        serverNow: () => Date.UTC(2026, 9, 23, 15),
        state: store.box.state as HomeState,
      };
    },
  };
});

vi.mock("../dashboard/use-period-summary", async () => {
  const { useSyncExternalStore } = await import("react");
  const refresh = () => {
    store.box.periodRefreshes += 1;
  };
  return {
    useComparisonReads: () => ({ comparison: null, salesComparison: null }),
    usePeriodSummary: () => {
      useSyncExternalStore(store.subscribe, store.version);
      return { refresh, state: store.box.periodState };
    },
  };
});

vi.mock("./home-copy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-copy")>()),
  offlineHome: () => store.box.copy,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
    organizations: [{ id: "org-a" }],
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
  ChartBlock: ({ summary }: { summary: { period?: { from: string } } }) => (
    <p>Gráfico desde {summary.period?.from ?? "o início do mês"}</p>
  ),
}));
vi.mock("./home-figures", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-figures")>()),
  TopProductsBlock: ({ title }: { title: string }) => <h2>{title}</h2>,
}));
vi.mock("./home-period-row", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-period-row")>()),
  HomePeriodPicker: ({
    disabled,
    onPreset,
  }: {
    disabled: boolean;
    onPreset: (preset: PeriodPreset) => void;
  }) => {
    const pickLastMonth = () => onPreset("last-month");
    return (
      <button
        aria-disabled={disabled || undefined}
        onClick={pickLastMonth}
        type="button"
      >
        Escolher mês passado
      </button>
    );
  },
}));

const { HomePage } = await import("./home-page");

const HIDDEN = { status: "hidden" } as const;

const MONTH = {
  cards: { salesCount: 3 },
  daily: [],
  generatedAt: "2026-10-23T15:00:00.000Z",
  quality: { itemLinesWithUnknownCost: 0, salesCount: 3 },
  topProducts: [],
};

const FIGURES = {
  data: {
    before: { cards: { salesCount: 2 }, daily: [] },
    month: MONTH,
    today: TODAY,
  },
  status: "ready",
} as const;

const UNSOLD = {
  ...MONTH,
  cards: { salesCount: 0 },
  quality: { itemLinesWithUnknownCost: 0, salesCount: 0 },
};

const UNSOLD_FIGURES = {
  ...FIGURES,
  data: { ...FIGURES.data, before: UNSOLD, month: UNSOLD },
};

const SUMMARY = {
  daily: [],
  generatedAt: "2026-10-23T14:00:00.000Z",
  period: LAST_MONTH,
  quality: { itemLinesWithUnknownCost: 0, level: "ok", salesCount: 3 },
  topProducts: [],
};

const READ = {
  error: null,
  isLoading: false,
  serverFailed: false,
  source: "server",
  summary: SUMMARY,
};

const COPY = {
  figures: {
    ...FIGURES.data,
    confirmedAt: "2026-10-23T14:00:00.000Z",
    stale: false,
    todayShown: true,
  },
  goal: { kind: "online-only" },
  rhythm: null,
};

const NO_COPY = {
  figures: null,
  goal: { kind: "online-only" },
  rhythm: null,
};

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

function go(next: Parameters<typeof store.set>[0]) {
  act(() => store.set(next));
}

const picker = () =>
  screen.queryByRole("button", { name: "Escolher mês passado" });
const refreshButtons = () =>
  screen.getAllByRole("button", { name: "Atualizar" });

function choosePeriod() {
  const button = picker();
  if (!button) {
    throw new Error("sem o seletor de período");
  }
  fireEvent.click(button);
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-10-23T15:00:00.000Z"),
    toFake: ["Date"],
  });
  store.set({
    copy: COPY,
    online: true,
    periodRefreshes: 0,
    periodState: READ,
    reloading: false,
    reloads: 0,
    state: stateOf(),
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Início, o botão Atualizar", () => {
  it("sem conexão fica desligado e o toque não lê nada", () => {
    store.set({ online: false });
    render(<HomePage />);
    for (const button of refreshButtons()) {
      expect(button.getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(button);
    }
    expect(store.box.reloads).toBe(0);
  });

  it("enquanto lê, um segundo toque não pede outra leitura", () => {
    store.set({ reloading: true });
    render(<HomePage />);
    for (const button of refreshButtons()) {
      fireEvent.click(button);
    }
    expect(store.box.reloads).toBe(0);
  });

  it("se a conexão cai no meio da leitura, deixa de girar e diz por que está desligado", () => {
    store.set({ online: false, reloading: true });
    render(<HomePage />);
    for (const button of refreshButtons()) {
      expect(button.getAttribute("aria-busy")).toBeNull();
      const reason = button.getAttribute("aria-describedby") ?? "";
      expect(document.getElementById(reason)?.textContent).toContain(
        "Sem conexão"
      );
    }
  });

  it("com um período escolhido, lê de novo a página e o período", () => {
    render(<HomePage />);
    choosePeriod();
    fireEvent.click(refreshButtons()[0] as HTMLElement);
    expect(store.box.reloads).toBe(1);
    expect(store.box.periodRefreshes).toBe(1);
  });

  it("em Este mês, não lê período nenhum", () => {
    render(<HomePage />);
    fireEvent.click(refreshButtons()[0] as HTMLElement);
    expect(store.box.reloads).toBe(1);
    expect(store.box.periodRefreshes).toBe(0);
  });
});

describe("Início, o seletor de período", () => {
  it("não aparece com a sessão recusada", () => {
    store.set({ state: stateOf({ sessionRefused: true }) });
    render(<HomePage />);
    expect(picker()).toBeNull();
  });

  it("não aparece na loja que vê os primeiros passos, que não tem cartões", () => {
    store.set({
      state: stateOf({
        checklist: {
          data: { product: false, sale: false, stock: false },
          status: "ready",
        },
        figures: UNSOLD_FIGURES,
      }),
    });
    render(<HomePage />);
    expect(screen.getByRole("link", { name: "Nova venda" })).toBeTruthy();
    expect(screen.queryByText("Cartões")).toBeNull();
    expect(picker()).toBeNull();
  });

  it("continua ligado quando a leitura falha e a cópia do aparelho fica na tela", () => {
    store.set({
      state: stateOf({ figures: { retryable: true, status: "error" } }),
    });
    render(<HomePage />);
    expect(screen.getByText("Cartões")).toBeTruthy();
    expect(picker()?.getAttribute("aria-disabled")).toBeNull();
  });

  it("sem conexão e sem cópia, o período escolhido deixa de valer: Mais vendidos volta a ser do mês", () => {
    render(<HomePage />);
    choosePeriod();
    expect(
      screen.getByRole("heading", { name: "Mais vendidos de setembro" })
    ).toBeTruthy();
    go({ copy: NO_COPY, online: false });
    expect(picker()?.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Mais vendidos do mês")).toBeTruthy();
    expect(screen.queryByText("Mais vendidos de setembro")).toBeNull();
  });
});

describe("Início, o período escolhido", () => {
  it("a cópia do período não oferece Tentar novamente sem conexão, e oferece quando ela volta", () => {
    store.set({
      online: false,
      periodState: { ...READ, serverFailed: true, source: "cache" },
    });
    render(<HomePage />);
    choosePeriod();
    expect(screen.getByText("Gráfico desde 2026-09-01")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
    go({ online: true });
    expect(
      screen.getByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
  });

  it("desenha o gráfico do período mesmo quando o mês da cópia antiga não tem a série diária", () => {
    const { daily: _daily, ...monthWithoutSeries } = MONTH;
    store.set({
      copy: {
        ...COPY,
        figures: { ...COPY.figures, month: monthWithoutSeries },
      },
      online: false,
      periodState: { ...READ, source: "cache" },
    });
    render(<HomePage />);
    expect(screen.getByText("Cartões")).toBeTruthy();
    expect(screen.queryByText("Gráfico desde o início do mês")).toBeNull();
    choosePeriod();
    expect(screen.getByText("Gráfico desde 2026-09-01")).toBeTruthy();
  });
});
