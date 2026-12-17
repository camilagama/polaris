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

const STOCK = {
  data: {
    unknownCost: null,
    withoutStock: { count: 3, more: false },
  },
  status: "ready",
} as const;

function stateOf(overrides: Partial<HomeState> = {}): HomeState {
  return {
    checklist: HIDDEN,
    copyRefused: false,
    figures: FIGURES,
    goals: HIDDEN,
    rhythm: HIDDEN,
    sessionRefused: false,
    stock: STOCK,
    ...overrides,
  } as unknown as HomeState;
}

const STOCK_NAME = /3 variantes sem saldo/;
const DEVICE_NAME = /2 registros recusados neste aparelho/;
const STOCK_LINK = () => screen.getByRole("link", { name: STOCK_NAME });
const DEVICE_LINK = () => screen.getByRole("link", { name: DEVICE_NAME });

function title(): HTMLElement {
  return screen.getByRole("heading", { level: 1, name: "Início" });
}

function focusOn(element: HTMLElement): HTMLElement {
  element.focus();
  fireEvent.focus(element);
  return element;
}

function go(next: Partial<typeof store.box>) {
  act(() => store.set(next));
}

function open(next: { rejected: number; state?: HomeState }) {
  store.set({
    online: true,
    rejected: next.rejected,
    state: next.state ?? stateOf(),
  });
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

describe("Início, Precisa de ação sem conexão", () => {
  it("só linhas de estoque: o bloco sai e o foco vai ao título Início, sem rolar", () => {
    open({ rejected: 0 });
    const link = focusOn(STOCK_LINK());
    expect(document.activeElement).toBe(link);
    const focus = vi.spyOn(title(), "focus");
    go({ online: false });
    expect(link.isConnected).toBe(false);
    expect(document.querySelector("#home-attention")).toBeNull();
    expect(document.activeElement).toBe(title());
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
  });

  it("estoque e Pendências, foco na linha de estoque: o bloco vira a linha única e o foco vai ao título", () => {
    open({ rejected: 2 });
    const link = focusOn(STOCK_LINK());
    go({ online: false });
    expect(link.isConnected).toBe(false);
    expect(screen.getByRole("link", { name: DEVICE_NAME })).toBeTruthy();
    expect(document.activeElement).toBe(title());
  });

  it("estoque e Pendências, foco na linha de Pendências: o foco não cai no corpo da página", () => {
    open({ rejected: 2 });
    const link = focusOn(DEVICE_LINK());
    go({ online: false });
    expect(link.isConnected).toBe(false);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(title());
  });

  it("a sessão recusada tira as mesmas linhas: o foco vai ao título", () => {
    open({ rejected: 2 });
    const link = focusOn(STOCK_LINK());
    go({ state: stateOf({ sessionRefused: true }) });
    expect(link.isConnected).toBe(false);
    expect(document.activeElement).toBe(title());
  });

  it("a sessão recusada sem registros recusados tira o bloco inteiro: o foco vai ao título", () => {
    open({ rejected: 0 });
    const link = focusOn(STOCK_LINK());
    go({ state: stateOf({ sessionRefused: true }) });
    expect(link.isConnected).toBe(false);
    expect(document.activeElement).toBe(title());
  });

  it("a leitura do estoque que falha tira as linhas: o foco vai ao título", () => {
    open({ rejected: 2 });
    const link = focusOn(STOCK_LINK());
    go({ state: stateOf({ stock: { status: "error" } as never }) });
    expect(link.isConnected).toBe(false);
    expect(document.activeElement).toBe(title());
  });

  it("não move o foco de quem estava em outro controle", () => {
    open({ rejected: 2 });
    const other = focusOn(screen.getByRole("link", { name: "Nova venda" }));
    go({ online: false });
    expect(document.activeElement).toBe(other);
  });

  it("não move o foco de quem não estava em nada", () => {
    open({ rejected: 2 });
    go({ online: false });
    expect(document.activeElement).toBe(document.body);
  });

  it("não puxa o foco de quem saiu da linha para outro controle antes da queda", () => {
    open({ rejected: 2 });
    const inside = focusOn(STOCK_LINK());
    const other = screen.getByRole("link", { name: "Nova venda" });
    other.focus();
    fireEvent.blur(inside);
    fireEvent.focus(other);
    go({ online: false });
    expect(document.activeElement).toBe(other);
  });

  it("deixa o foco onde está quando a conexão volta", () => {
    open({ rejected: 0 });
    focusOn(STOCK_LINK());
    go({ online: false });
    expect(document.activeElement).toBe(title());
    go({ online: true });
    expect(document.activeElement).toBe(title());
  });
});
