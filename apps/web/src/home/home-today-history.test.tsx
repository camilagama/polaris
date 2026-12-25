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

const store = vi.hoisted(() => ({
  copy: null as unknown,
  navigate: vi.fn(),
  online: true,
  state: null as unknown,
  timezone: "America/Sao_Paulo",
}));

vi.mock("../app-shell/address", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/address")>()),
  navigateInApp: store.navigate,
}));
vi.mock("./use-home", async (importOriginal) => {
  const original = await importOriginal<typeof import("./use-home")>();
  const nothing = () => undefined;
  return {
    ...original,
    useHome: () => ({
      online: store.online,
      reads: { goals: false, inventory: false, report: true },
      reload: nothing,
      reloading: false,
      retryFigures: nothing,
      retryGoals: nothing,
      retryRhythm: nothing,
      serverNow: () => Date.parse(NOW),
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
    organization: { role: "owner", timezone: store.timezone },
    organizationId: "org-a",
    organizations: [{ id: "org-a" }],
  }),
}));
vi.mock("./use-home-period", () => ({
  useHomePeriod: () => ({
    chosen: false,
    period: { from: "2026-10-01", to: "2026-10-31" },
    refresh: () => undefined,
    source: null,
    state: { isLoading: false },
    today:
      (store.state as { figures: { data?: { today: string } } }).figures.data
        ?.today ?? "2026-10-23",
  }),
}));
vi.mock("./use-first-steps-memory", () => ({
  useFirstStepsMemory: () => "sold",
}));
vi.mock("./closed-store-line", () => ({
  ClosedStoreLine: () => null,
  ReopenedNotice: () => null,
}));
vi.mock("./home-chart", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-chart")>()),
  ChartBlock: () => null,
}));
vi.mock("./home-rhythm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-rhythm")>()),
  RhythmBlock: () => null,
}));
vi.mock("./home-period-row", () => ({
  HomePeriodNotes: () => null,
  HomePeriodPicker: () => null,
}));

const { HomePage } = await import("./home-page");

const ANY_ARROW_NAME = /de hoje no Histórico$/;

const HIDDEN = { status: "hidden" } as const;
/** Noon of the 23rd in São Paulo. */
const NOW = "2026-10-23T15:00:00.000Z";
/** 23:30 of the 23rd in São Paulo, already the 24th in UTC. */
const LATE_NIGHT = "2026-10-24T02:30:00.000Z";

function stateOf(today: string, salesToday: number): HomeState {
  const daily = [
    {
      costs: "10.00",
      date: today,
      netSales: salesToday > 0 ? "320.10" : "0.00",
      operatingExpenses: "0.00",
      operatingResult: "100.00",
      salesCount: salesToday,
    },
  ];
  const summary = {
    cards: {
      marginPercent: "30.00",
      netSales: "500.00",
      operatingResult: "150.00",
      salesCount: 5,
      ticket: "100.00",
    },
    daily,
    generatedAt: NOW,
    period: { from: `${today.slice(0, 7)}-01`, to: today },
    quality: { itemLines: 5, itemLinesWithUnknownCost: 0, salesCount: 5 },
    topProducts: [],
  };
  return {
    checklist: HIDDEN,
    copyRefused: false,
    figures: {
      data: { before: { ...summary, daily: [] }, month: summary, today },
      status: "ready",
    },
    goals: HIDDEN,
    rhythm: HIDDEN,
    sessionRefused: false,
    stock: HIDDEN,
  } as unknown as HomeState;
}

function copyOf(today: string) {
  const { data } = (
    stateOf(today, 3) as unknown as {
      figures: { data: Record<string, unknown> };
    }
  ).figures;
  return {
    figures: {
      ...data,
      confirmedAt: NOW,
      stale: false,
      todayShown: true,
    },
    goal: { kind: "online-only" },
    rhythm: null,
  };
}

const arrow = (name: string) => screen.queryByRole("button", { name });
const THREE = "Ver as 3 vendas de hoje no Histórico";
const anyArrow = () => screen.queryByRole("button", { name: ANY_ARROW_NAME });
const title = () => screen.getByRole("heading", { level: 1 });
const todaySlider = () =>
  screen.getByRole("slider", { name: "Vendas por dia, últimos 30 dias" });

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date(NOW),
    toFake: ["Date"],
  });
  store.copy = null;
  store.navigate.mockReset();
  store.online = true;
  store.timezone = "America/Sao_Paulo";
  store.state = stateOf("2026-10-23", 3);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Vendas hoje abre o Histórico de hoje", () => {
  it("o toque leva o período de hoje a hoje, sem Situação", () => {
    render(<HomePage />);
    fireEvent.click(screen.getByRole("button", { name: THREE }));
    expect(store.navigate.mock.calls).toStrictEqual([
      [
        "/sales/history",
        { historyPeriod: { from: "2026-10-23", to: "2026-10-23" } },
      ],
    ]);
  });

  it("com uma venda o nome fica no singular", () => {
    store.state = stateOf("2026-10-23", 1);
    render(<HomePage />);
    expect(arrow("Ver a venda de hoje no Histórico")).not.toBeNull();
  });

  it("sem venda hoje não há botão", () => {
    store.state = stateOf("2026-10-23", 0);
    render(<HomePage />);
    expect(screen.getByRole("region", { name: "Vendas hoje" })).toBeTruthy();
    expect(anyArrow()).toBeNull();
  });

  it("perto da meia-noite, o dia é o do fuso da loja, não o de UTC nem o do aparelho", async () => {
    vi.setSystemTime(new Date(LATE_NIGHT));
    const { storeToday } = await import("./home-model");
    const day = storeToday(LATE_NIGHT, store.timezone);
    store.state = stateOf(day, 3);
    render(<HomePage />);
    fireEvent.click(screen.getByRole("button", { name: THREE }));
    expect(store.navigate).toHaveBeenCalledWith("/sales/history", {
      historyPeriod: { from: "2026-10-23", to: "2026-10-23" },
    });
  });

  it("sobre a cópia do aparelho, sem conexão, não há botão", () => {
    store.copy = copyOf("2026-10-23");
    store.online = false;
    render(<HomePage />);
    expect(screen.getByRole("region", { name: "Vendas hoje" })).toBeTruthy();
    expect(anyArrow()).toBeNull();
  });

  it("com conexão e a leitura falhada, sobre a cópia, não há botão", () => {
    store.copy = copyOf("2026-10-23");
    store.state = {
      ...stateOf("2026-10-23", 3),
      figures: { retryable: true, status: "error" },
    };
    render(<HomePage />);
    expect(screen.getByRole("region", { name: "Vendas hoje" })).toBeTruthy();
    expect(anyArrow()).toBeNull();
  });

  it("enquanto se lê um dia no minigráfico o botão sai, e volta ao soltar", () => {
    vi.useFakeTimers({
      now: new Date(NOW),
      toFake: ["Date", "setTimeout", "clearTimeout"],
    });
    render(<HomePage />);
    fireEvent.change(todaySlider(), { target: { value: "28" } });
    expect(anyArrow()).toBeNull();
    fireEvent.blur(todaySlider());
    act(() => {
      vi.runAllTimers();
    });
    expect(anyArrow()).not.toBeNull();
  });

  it("o foco na seta vai ao título quando ela sai porque se lê um dia", () => {
    render(<HomePage />);
    const button = screen.getByRole("button", { name: THREE });
    act(() => button.focus());
    fireEvent.change(todaySlider(), { target: { value: "28" } });
    expect(document.activeElement).toBe(title());
  });

  it("o foco na seta vai ao título quando a conexão cai e os cartões saem inteiros", () => {
    const view = render(<HomePage />);
    const button = screen.getByRole("button", { name: THREE });
    act(() => button.focus());
    store.copy = {
      figures: null,
      goal: { kind: "online-only" },
      rhythm: null,
    };
    store.online = false;
    view.rerender(<HomePage />);
    expect(anyArrow()).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("o foco na seta vai ao título quando a sessão é recusada e os cartões saem", () => {
    const view = render(<HomePage />);
    const button = screen.getByRole("button", { name: THREE });
    act(() => button.focus());
    store.state = { ...stateOf("2026-10-23", 3), sessionRefused: true };
    view.rerender(<HomePage />);
    expect(anyArrow()).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("quem já saiu da seta não tem o foco mexido quando a conexão cai", () => {
    const view = render(<HomePage />);
    const button = screen.getByRole("button", { name: THREE });
    act(() => button.focus());
    act(() => button.blur());
    store.copy = copyOf("2026-10-23");
    store.online = false;
    view.rerender(<HomePage />);
    expect(document.activeElement).toBe(document.body);
  });
});
