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
    online: boolean;
    rejected: number;
    state: unknown;
    version: number;
  } = { online: true, rejected: 0, state: null, version: 0 };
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

vi.mock("./use-home", async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  const original = await importOriginal<typeof import("./use-home")>();
  const nothing = () => undefined;
  return {
    ...original,
    useHome: () => {
      useSyncExternalStore(store.subscribe, store.version);
      return {
        online: store.box.online,
        reads: { goals: false, inventory: true, report: true },
        reload: nothing,
        reloading: false,
        retryFigures: nothing,
        retryGoals: nothing,
        retryRhythm: nothing,
        serverNow: () => Date.UTC(2026, 9, 23, 15),
        state: store.box.state as HomeState,
      };
    },
  };
});

vi.mock("./home-copy", async (importOriginal) => {
  const original = await importOriginal<typeof import("./home-copy")>();
  return {
    ...original,
    offlineHome: () => ({
      figures: {
        ...FIGURES.data,
        confirmedAt: "2026-10-23T14:00:00.000Z",
        stale: false,
        todayShown: true,
      },
      goal: { kind: "online-only" },
      rhythm: null,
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
    period: { from: "2026-10-01", to: TODAY },
    refresh: () => undefined,
    source: null,
    state: { isLoading: false },
    today: TODAY,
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
vi.mock("../offline/runtime/runtime-context", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../offline/runtime/runtime-context")
  >()),
  useRuntimeSnapshot: () => ({ counts: { rejected: store.box.rejected } }),
}));
vi.mock("./home-period-row", () => ({
  HomePeriodNotes: () => null,
  HomePeriodPicker: () => null,
}));

const { HomePage } = await import("./home-page");

const HIDDEN = { status: "hidden" } as const;

const FIGURES = {
  data: {
    before: { cards: { salesCount: 2 }, daily: [] },
    month: {
      cards: { salesCount: 3 },
      daily: [],
      generatedAt: "2026-10-23T15:00:00.000Z",
      quality: { itemLinesWithUnknownCost: 0, salesCount: 3 },
    },
    today: TODAY,
  },
  status: "ready",
} as const;

const UNKNOWN_COST_FIGURES = {
  ...FIGURES,
  data: {
    ...FIGURES.data,
    month: {
      ...FIGURES.data.month,
      quality: { itemLinesWithUnknownCost: 2, salesCount: 3 },
    },
  },
} as const;

function stockOf(counts: { unknownCost: number; withoutStock: number }) {
  const page = (count: number) => ({ count, more: false });
  return {
    data: {
      unknownCost: counts.unknownCost > 0 ? page(counts.unknownCost) : null,
      withoutStock: page(counts.withoutStock),
    },
    status: "ready",
  } as const;
}

function stateOf(counts: {
  unknownCost: number;
  withoutStock: number;
}): HomeState {
  return {
    checklist: HIDDEN,
    copyRefused: false,
    figures: UNKNOWN_COST_FIGURES,
    goals: HIDDEN,
    rhythm: HIDDEN,
    sessionRefused: false,
    stock: stockOf(counts),
  } as unknown as HomeState;
}

const STOCK_NAME = /3 variantes sem saldo/;
const COST_NAME = /2 variantes sem custo/;
const DEVICE_NAME = /2 registros recusados neste aparelho/;
const STOCK_LINK = () => screen.getByRole("link", { name: STOCK_NAME });
const COST_LINK = () => screen.getByRole("link", { name: COST_NAME });
const DEVICE_LINK = () => screen.getByRole("link", { name: DEVICE_NAME });

function title(): HTMLElement {
  return screen.getByRole("heading", { level: 1, name: "Início" });
}

function focusOn(element: HTMLElement): HTMLElement {
  element.focus();
  fireEvent.focus(element);
  return element;
}

function reread(state: HomeState) {
  act(() => store.set({ state }));
}

function open(rejected: number, state: HomeState) {
  store.set({ online: true, rejected, state });
  render(<HomePage />);
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-10-23T15:00:00.000Z"),
    toFake: ["Date"],
  });
  store.set({ online: true, rejected: 0 });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Início, Precisa de ação: releitura do estoque que tira linhas", () => {
  it("a única linha sai: o bloco some e o foco vai ao título Início, sem rolar", () => {
    open(0, stateOf({ unknownCost: 0, withoutStock: 3 }));
    const link = focusOn(STOCK_LINK());
    const focus = vi.spyOn(title(), "focus");
    reread(stateOf({ unknownCost: 0, withoutStock: 0 }));
    expect(link.isConnected).toBe(false);
    expect(document.querySelector("#home-attention")).toBeNull();
    expect(document.activeElement).toBe(title());
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });

  it("duas linhas de estoque, sai a que tinha o foco e a outra fica: o foco não cai no corpo", () => {
    open(0, stateOf({ unknownCost: 2, withoutStock: 3 }));
    const link = focusOn(STOCK_LINK());
    reread(stateOf({ unknownCost: 2, withoutStock: 0 }));
    expect(link.isConnected).toBe(false);
    expect(COST_LINK()).toBeTruthy();
    expect(document.activeElement).toBe(title());
  });

  it("duas linhas de estoque, sai a outra e a do foco fica: o foco não cai no corpo", () => {
    open(0, stateOf({ unknownCost: 2, withoutStock: 3 }));
    focusOn(COST_LINK());
    reread(stateOf({ unknownCost: 2, withoutStock: 0 }));
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(title());
  });

  it("três linhas, sai a de estoque que tinha o foco: o foco vai ao título", () => {
    open(2, stateOf({ unknownCost: 2, withoutStock: 3 }));
    const link = focusOn(STOCK_LINK());
    reread(stateOf({ unknownCost: 2, withoutStock: 0 }));
    expect(link.isConnected).toBe(false);
    expect(document.activeElement).toBe(title());
  });

  it("linha de estoque e Pendências, sai a de estoque com o foco em Pendências: o foco não cai no corpo", () => {
    open(2, stateOf({ unknownCost: 0, withoutStock: 3 }));
    focusOn(DEVICE_LINK());
    reread(stateOf({ unknownCost: 0, withoutStock: 0 }));
    expect(document.activeElement).toBe(title());
  });

  it("a releitura que mantém a linha com o foco não move o foco", () => {
    open(0, stateOf({ unknownCost: 0, withoutStock: 3 }));
    const link = focusOn(STOCK_LINK());
    const focus = vi.spyOn(title(), "focus");
    reread(stateOf({ unknownCost: 0, withoutStock: 5 }));
    expect(document.activeElement).toBe(link);
    expect(focus).not.toHaveBeenCalled();
  });

  it("três linhas, sai uma e a do foco fica na lista: o foco não muda", () => {
    open(2, stateOf({ unknownCost: 2, withoutStock: 3 }));
    const link = focusOn(DEVICE_LINK());
    const focus = vi.spyOn(title(), "focus");
    reread(stateOf({ unknownCost: 0, withoutStock: 3 }));
    expect(focus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(link);
  });

  it("o foco que já foi ao título não é puxado de novo por uma releitura que tira a outra linha", () => {
    open(0, stateOf({ unknownCost: 2, withoutStock: 3 }));
    focusOn(STOCK_LINK());
    reread(stateOf({ unknownCost: 2, withoutStock: 0 }));
    expect(document.activeElement).toBe(title());
    const blank = screen.getByRole("link", { name: "Nova venda" });
    blank.focus();
    blank.blur();
    expect(document.activeElement).toBe(document.body);
    const focus = vi.spyOn(title(), "focus");
    reread(stateOf({ unknownCost: 0, withoutStock: 0 }));
    expect(focus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });

  it("não move o foco de quem estava em outro controle", () => {
    open(0, stateOf({ unknownCost: 2, withoutStock: 3 }));
    const other = focusOn(screen.getByRole("link", { name: "Nova venda" }));
    reread(stateOf({ unknownCost: 0, withoutStock: 0 }));
    expect(document.activeElement).toBe(other);
  });

  it("não move o foco de quem não estava em nada", () => {
    open(0, stateOf({ unknownCost: 2, withoutStock: 3 }));
    reread(stateOf({ unknownCost: 0, withoutStock: 0 }));
    expect(document.activeElement).toBe(document.body);
  });

  it("não puxa o foco de quem saiu da linha para outro controle antes da releitura", () => {
    open(0, stateOf({ unknownCost: 2, withoutStock: 3 }));
    const inside = focusOn(STOCK_LINK());
    const other = screen.getByRole("link", { name: "Nova venda" });
    other.focus();
    fireEvent.blur(inside);
    fireEvent.focus(other);
    reread(stateOf({ unknownCost: 0, withoutStock: 0 }));
    expect(document.activeElement).toBe(other);
  });
});
