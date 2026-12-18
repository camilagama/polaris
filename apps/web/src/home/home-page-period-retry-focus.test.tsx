// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeState } from "./use-home";

const store = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const box: {
    figures: { failed: boolean };
    home: unknown;
    period: unknown;
    refreshes: number;
    version: number;
    retriesOfFigures: number;
  } = {
    figures: { failed: false },
    home: null,
    period: null,
    refreshes: 0,
    retriesOfFigures: 0,
    version: 0,
  };
  const notify = () => {
    box.version += 1;
    for (const listener of listeners) {
      listener();
    }
  };
  return {
    box,
    set(key: "home" | "period", next: unknown) {
      box[key] = next;
      notify();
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

vi.mock("./use-home", async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  const original = await importOriginal<typeof import("./use-home")>();
  const reload = () => undefined;
  const serverNow = () => Date.UTC(2026, 9, 23, 15);
  const retryFigures = () => {
    store.box.retriesOfFigures += 1;
    store.set("home", { ...(store.box.home as object), figures: LOADING_READ });
  };
  const retryNothing = () => undefined;
  return {
    ...original,
    useHome: () => {
      useSyncExternalStore(store.subscribe, store.version);
      return {
        online: true,
        reads: { goals: true, inventory: false, report: true },
        reload,
        reloading: false,
        retryFigures,
        retryGoals: retryNothing,
        retryRhythm: retryNothing,
        serverNow,
        state: store.box.home as HomeState,
      };
    },
  };
});

const LOADING_READ = { status: "loading" } as const;

vi.mock("./home-copy", async (importOriginal) => {
  const original = await importOriginal<typeof import("./home-copy")>();
  return {
    ...original,
    offlineHome: (...args: Parameters<typeof original.offlineHome>) =>
      store.box.figures.failed
        ? {
            figures: {
              ...FIGURES.data,
              confirmedAt: "2026-10-23T14:00:00.000Z",
              stale: false,
              todayShown: true,
            },
            goal: { kind: "online-only" },
            rhythm: null,
          }
        : original.offlineHome(...args),
  };
});

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
    organizations: [{ id: "org-a" }],
  }),
}));
vi.mock("./use-home-period", async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  const original = await importOriginal<typeof import("./use-home-period")>();
  const refresh = () => {
    store.box.refreshes += 1;
    store.set("period", {
      ...(store.box.period as { state: object }),
      state: {
        ...(store.box.period as { state: object }).state,
        error: null,
        isLoading: true,
        serverFailed: false,
      },
    });
  };
  return {
    ...original,
    useHomePeriod: () => {
      useSyncExternalStore(store.subscribe, store.version);
      return { ...(store.box.period as object), refresh };
    },
  };
});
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
    month,
  }: {
    month: { error?: React.ReactNode; kind: string };
  }) => (month.kind === "error" ? month.error : <p>Cartões</p>),
}));
vi.mock("./home-chart", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-chart")>()),
  ChartBlock: () => <p>Gráfico</p>,
}));
vi.mock("./home-figures", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-figures")>()),
  TopProductsBlock: () => <p>Mais vendidos</p>,
}));
vi.mock("./home-attention", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-attention")>()),
  AttentionBlock: () => null,
  AttentionNotes: () => null,
}));
vi.mock("./home-period-row", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-period-row")>()),
  HomePeriodPicker: () => <button type="button">Período</button>,
}));

const { HomePage } = await import("./home-page");

const HIDDEN = { status: "hidden" } as const;
const FAILED = { retryable: true, status: "error" } as const;
const PERIOD = { from: "2026-09-01", to: "2026-09-30" };
const UPDATE_FAILED = "Não foi possível atualizar agora.";
const PERIOD_FAILED = "Não foi possível carregar os números do período.";

const FIGURES = {
  data: {
    before: { cards: { salesCount: 2 }, daily: [] },
    month: {
      cards: { salesCount: 3 },
      daily: [],
      generatedAt: "2026-10-23T15:00:00.000Z",
      quality: { itemLinesWithUnknownCost: 0, salesCount: 3 },
    },
    today: "2026-10-23",
  },
  status: "ready",
} as const;

const SUMMARY = {
  daily: [],
  generatedAt: "2026-10-23T15:00:00.000Z",
  period: PERIOD,
  quality: { itemLinesWithUnknownCost: 0, level: "ok", salesCount: 3 },
  topProducts: [],
};

function homeOf(overrides: Record<string, unknown> = {}): HomeState {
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

function periodOf(
  state: Record<string, unknown>,
  withSource: boolean
): Record<string, unknown> {
  return {
    chosen: true,
    period: PERIOD,
    source: withSource
      ? {
          comparison: null,
          kind: "period",
          salesComparison: null,
          summary: SUMMARY,
          today: "2026-09-30",
        }
      : null,
    state: {
      error: null,
      isLoading: false,
      serverFailed: false,
      source: "server",
      summary: withSource ? SUMMARY : null,
      ...state,
    },
    today: "2026-10-23",
  };
}

const SCENES = [
  {
    failing: () => periodOf({ error: UPDATE_FAILED }, true),
    name: "a linha do período, com a atualização que falhou",
    read: () => periodOf({}, true),
  },
  {
    failing: () => periodOf({ serverFailed: true, source: "cache" }, true),
    name: "a linha do período, com a cópia do aparelho e o servidor fora",
    read: () => periodOf({ source: "cache" }, true),
  },
  {
    failing: () => periodOf({ error: PERIOD_FAILED }, false),
    name: "o erro do período sem números",
    read: () => periodOf({}, true),
  },
];

function retryButtons(): HTMLElement[] {
  return screen.queryAllByRole("button", { name: "Tentar novamente" });
}

function retryButton(): HTMLElement {
  const [button] = retryButtons();
  if (!button) {
    throw new Error("sem o botão Tentar novamente");
  }
  return button;
}

function title(): HTMLElement {
  return screen.getByRole("heading", { level: 1, name: "Início" });
}

function focusRetry(button: HTMLElement = retryButton()): HTMLElement {
  button.focus();
  fireEvent.focus(button);
  return button;
}

function setPeriod(next: unknown) {
  act(() => store.set("period", next));
}

function setHome(next: HomeState) {
  act(() => store.set("home", next));
}

beforeEach(() => {
  store.box.refreshes = 0;
  store.box.retriesOfFigures = 0;
  store.box.figures = { failed: false };
  store.box.home = homeOf();
  store.box.period = periodOf({}, true);
});

afterEach(() => {
  cleanup();
});

describe.each(SCENES)("Início, Tentar novamente: $name", (scene) => {
  it("leva o foco ao título quando o botão sai e o deixa lá quando os números chegam", () => {
    store.box.period = scene.failing();
    render(<HomePage />);
    fireEvent.click(focusRetry());
    expect(store.box.refreshes).toBe(1);
    expect(document.activeElement).toBe(title());
    setPeriod(scene.read());
    expect(document.activeElement).toBe(title());
  });

  it("deixa o foco no título quando a leitura falha de novo", () => {
    store.box.period = scene.failing();
    render(<HomePage />);
    fireEvent.click(focusRetry());
    expect(document.activeElement).toBe(title());
    setPeriod(scene.failing());
    expect(retryButtons()).toHaveLength(1);
    expect(document.activeElement).toBe(title());
  });

  it("não tira o foco de outro controle para onde a pessoa já foi", () => {
    store.box.period = scene.failing();
    render(<HomePage />);
    const retry = focusRetry();
    const other = screen.getByRole("link", { name: "Nova venda" });
    other.focus();
    fireEvent.blur(retry);
    fireEvent.focus(other);
    fireEvent.click(retry);
    expect(document.activeElement).toBe(other);
  });

  it("abrir o Início com o erro, e a releitura automática, não movem o foco", () => {
    store.box.period = scene.failing();
    render(<HomePage />);
    expect(document.activeElement).toBe(document.body);
    setPeriod(periodOf({ isLoading: true }, false));
    expect(document.activeElement).toBe(document.body);
    setPeriod(scene.read());
    expect(document.activeElement).toBe(document.body);
  });

  it("outro bloco terminar de ler não move o foco do botão em que a pessoa está", () => {
    store.box.period = scene.failing();
    store.box.home = homeOf({ goals: FAILED });
    render(<HomePage />);
    const buttons = retryButtons();
    expect(buttons).toHaveLength(2);
    const mine = focusRetry(buttons[0]);
    setHome(homeOf({ goals: { data: [], status: "ready" } }));
    expect(document.activeElement).toBe(mine);
  });

  it("o botão tocado leva o foco ao título e o outro bloco terminar depois não o move", () => {
    store.box.period = scene.failing();
    store.box.home = homeOf({ goals: FAILED });
    render(<HomePage />);
    fireEvent.click(focusRetry(retryButtons()[0]));
    expect(document.activeElement).toBe(title());
    setHome(homeOf({ goals: { data: [], status: "ready" } }));
    expect(document.activeElement).toBe(title());
  });
});

describe("Início, Tentar novamente do aviso da cópia do aparelho", () => {
  beforeEach(() => {
    store.box.figures = { failed: true };
    store.box.home = homeOf({ figures: FAILED });
    store.box.period = periodOf({}, true);
    store.box.period = { ...(store.box.period as object), chosen: false };
  });

  it("leva o foco ao título quando o aviso sai e o deixa lá quando os números chegam", () => {
    render(<HomePage />);
    expect(screen.getByText("Não deu para atualizar")).toBeTruthy();
    fireEvent.click(focusRetry());
    expect(store.box.retriesOfFigures).toBe(1);
    expect(screen.queryByText("Não deu para atualizar")).toBeNull();
    expect(document.activeElement).toBe(title());
    store.box.figures = { failed: false };
    setHome(homeOf());
    expect(document.activeElement).toBe(title());
  });

  it("deixa o foco no título quando a leitura falha de novo", () => {
    render(<HomePage />);
    fireEvent.click(focusRetry());
    expect(document.activeElement).toBe(title());
    store.box.figures = { failed: true };
    setHome(homeOf({ figures: FAILED }));
    expect(retryButtons()).toHaveLength(1);
    expect(document.activeElement).toBe(title());
  });

  it("não tira o foco de outro controle para onde a pessoa já foi", () => {
    render(<HomePage />);
    const retry = focusRetry();
    const other = screen.getByRole("link", { name: "Nova venda" });
    other.focus();
    fireEvent.blur(retry);
    fireEvent.focus(other);
    fireEvent.click(retry);
    expect(document.activeElement).toBe(other);
  });

  it("a página não rola: o foco vai ao título sem rolar", () => {
    render(<HomePage />);
    const focus = vi.spyOn(title(), "focus");
    fireEvent.click(focusRetry());
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });
});

describe("Início, o foco do período e a página", () => {
  it("o foco vai ao título sem rolar a página", () => {
    store.box.period = periodOf({ error: UPDATE_FAILED }, true);
    render(<HomePage />);
    const focus = vi.spyOn(title(), "focus");
    fireEvent.click(focusRetry());
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });
});
