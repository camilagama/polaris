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

type Retry = "figures" | "goals" | "rhythm";

const store = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const box: {
    retries: Record<Retry, number>;
    state: unknown;
  } = { retries: { figures: 0, goals: 0, rhythm: 0 }, state: null };
  return {
    box,
    get: () => box.state,
    set(next: unknown) {
      box.state = next;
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
  };
});

vi.mock("./use-home", async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  const original = await importOriginal<typeof import("./use-home")>();
  const reload = () => undefined;
  const serverNow = () => Date.UTC(2026, 9, 23, 15);
  const retry = (key: "figures" | "goals" | "rhythm") => () => {
    store.box.retries[key] += 1;
    const current = store.get() as Record<string, unknown>;
    store.set({ ...current, [key]: { status: "loading" } });
  };
  const retries = {
    retryFigures: retry("figures"),
    retryGoals: retry("goals"),
    retryRhythm: retry("rhythm"),
  };
  return {
    ...original,
    useHome: () => ({
      online: true,
      reads: { goals: true, inventory: false, report: true },
      reload,
      reloading: false,
      ...retries,
      serverNow,
      state: useSyncExternalStore(store.subscribe, store.get) as HomeState,
    }),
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
vi.mock("./use-home-period", () => ({
  useHomePeriod: () => ({
    chosen: false,
    period: { from: "2026-10-01", to: "2026-10-23" },
    refresh: () => undefined,
    source: null,
    state: { isLoading: false },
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
vi.mock("./home-period-row", () => ({
  HomePeriodNotes: () => null,
  HomePeriodPicker: () => null,
}));

const { HomePage } = await import("./home-page");

const HIDDEN = { status: "hidden" } as const;
const FAILED = { retryable: true, status: "error" } as const;
const LOADING = { status: "loading" } as const;
const RHYTHM = { count: [], from: "2026-04-26", net: [] };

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

function stateOf(overrides: Record<string, unknown>): HomeState {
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

const CASES = [
  {
    block: "figures" as const,
    failing: () => stateOf({ figures: FAILED }),
    ready: () => stateOf({}),
    sentence: "Não foi possível carregar os números da loja.",
  },
  {
    block: "goals" as const,
    failing: () => stateOf({ goals: FAILED }),
    ready: () => stateOf({ goals: { data: [], status: "ready" } }),
    sentence: "Não foi possível carregar a meta.",
  },
  {
    block: "rhythm" as const,
    failing: () => stateOf({ rhythm: FAILED }),
    ready: () => stateOf({ rhythm: { data: RHYTHM, status: "ready" } }),
    sentence: "Não foi possível carregar o ritmo de vendas.",
  },
];

function retryButton(): HTMLElement {
  return screen.getByRole("button", { name: "Tentar novamente" });
}

function title(): HTMLElement {
  return screen.getByRole("heading", { level: 1, name: "Início" });
}

function focusRetry(): HTMLElement {
  const button = retryButton();
  button.focus();
  fireEvent.focus(button);
  return button;
}

function setState(next: HomeState) {
  act(() => store.set(next));
}

beforeEach(() => {
  store.box.retries = { figures: 0, goals: 0, rhythm: 0 };
});

afterEach(() => {
  cleanup();
});

describe.each(CASES)("Início, Tentar novamente de $block", (item) => {
  it("leva o foco ao título Início durante a leitura e o deixa lá quando a leitura chega", () => {
    store.set(item.failing());
    render(<HomePage />);
    expect(screen.getByText(item.sentence)).toBeTruthy();
    fireEvent.click(focusRetry());
    expect(store.box.retries[item.block]).toBe(1);
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
    expect(document.activeElement).toBe(title());
    setState(item.ready());
    expect(document.activeElement).toBe(title());
  });

  it("deixa o foco no título quando a leitura falha de novo", () => {
    store.set(item.failing());
    render(<HomePage />);
    fireEvent.click(focusRetry());
    expect(document.activeElement).toBe(title());
    setState(item.failing());
    expect(retryButton()).toBeTruthy();
    expect(document.activeElement).toBe(title());
  });

  it("não tira o foco de outro controle para onde a pessoa já foi", () => {
    store.set(item.failing());
    render(<HomePage />);
    const retry = focusRetry();
    const other = screen.getByRole("link", { name: "Nova venda" });
    other.focus();
    fireEvent.blur(retry);
    fireEvent.focus(other);
    fireEvent.click(retry);
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
    expect(document.activeElement).toBe(other);
  });

  it("abrir o Início com o erro, e a releitura automática, não movem o foco", () => {
    store.set(item.failing());
    render(<HomePage />);
    expect(document.activeElement).toBe(document.body);
    setState(stateOf({ [item.block]: LOADING }));
    expect(document.activeElement).toBe(document.body);
    setState(item.ready());
    expect(document.activeElement).toBe(document.body);
  });
});

describe("Início, Meta e Ritmo em erro ao mesmo tempo", () => {
  const both = () => stateOf({ goals: FAILED, rhythm: FAILED });

  it("o outro bloco terminar não tira o foco do botão em que a pessoa está", () => {
    store.set(both());
    render(<HomePage />);
    const buttons = screen.getAllByRole("button", { name: "Tentar novamente" });
    expect(buttons).toHaveLength(2);
    const rhythmRetry = buttons[1] as HTMLElement;
    rhythmRetry.focus();
    fireEvent.focus(rhythmRetry);
    setState(stateOf({ goals: { data: [], status: "ready" }, rhythm: FAILED }));
    expect(document.activeElement).toBe(rhythmRetry);
    expect(document.activeElement).not.toBe(title());
  });

  it("depois de tocar em um, a pessoa foi a outro controle e o outro bloco terminar não o move", () => {
    store.set(both());
    render(<HomePage />);
    const [goalRetry] = screen.getAllByRole("button", {
      name: "Tentar novamente",
    }) as [HTMLElement, HTMLElement];
    goalRetry.focus();
    fireEvent.focus(goalRetry);
    fireEvent.click(goalRetry);
    expect(document.activeElement).toBe(title());
    const other = screen.getByRole("link", { name: "Nova venda" });
    other.focus();
    setState(
      stateOf({
        goals: LOADING,
        rhythm: { data: RHYTHM, status: "ready" },
      })
    );
    expect(document.activeElement).toBe(other);
  });

  it("o botão tocado leva o foco ao título e o outro bloco terminar depois não o move", () => {
    store.set(both());
    render(<HomePage />);
    const [goalRetry] = screen.getAllByRole("button", {
      name: "Tentar novamente",
    }) as [HTMLElement, HTMLElement];
    goalRetry.focus();
    fireEvent.focus(goalRetry);
    fireEvent.click(goalRetry);
    expect(document.activeElement).toBe(title());
    setState(
      stateOf({
        goals: LOADING,
        rhythm: { data: RHYTHM, status: "ready" },
      })
    );
    expect(document.activeElement).toBe(title());
  });
});

describe("Início, o título", () => {
  it("aceita o foco programático e a página não rola", () => {
    store.set(stateOf({ figures: FAILED }));
    render(<HomePage />);
    expect(title().getAttribute("tabindex")).toBe("-1");
    const focus = vi.spyOn(title(), "focus");
    fireEvent.click(focusRetry());
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });
});
