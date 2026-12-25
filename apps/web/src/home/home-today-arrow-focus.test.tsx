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
  online: true,
  state: null as unknown,
  timezone: "America/Sao_Paulo",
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

/** Noon of the 23rd in São Paulo. */
const NOW = "2026-10-23T15:00:00.000Z";
const TODAY = "2026-10-23";
const HIDDEN = { status: "hidden" } as const;
const THREE = "Ver as 3 vendas de hoje no Histórico";

function serverState(): HomeState {
  const summary = {
    cards: {
      marginPercent: "30.00",
      netSales: "500.00",
      operatingResult: "150.00",
      salesCount: 5,
      ticket: "100.00",
    },
    daily: [
      {
        costs: "10.00",
        date: TODAY,
        netSales: "320.10",
        operatingExpenses: "0.00",
        operatingResult: "100.00",
        salesCount: 3,
      },
    ],
    generatedAt: NOW,
    period: { from: "2026-10-01", to: TODAY },
    quality: { itemLines: 5, itemLinesWithUnknownCost: 0, salesCount: 5 },
    topProducts: [],
  };
  return {
    checklist: HIDDEN,
    copyRefused: false,
    figures: {
      data: {
        before: { ...summary, daily: [] },
        month: summary,
        today: TODAY,
      },
      status: "ready",
    },
    goals: HIDDEN,
    rhythm: HIDDEN,
    sessionRefused: false,
    stock: HIDDEN,
  } as unknown as HomeState;
}

const arrow = () => screen.queryByRole("button", { name: THREE });
const title = () => screen.getByRole("heading", { level: 1 });
const todaySlider = () =>
  screen.getByRole("slider", { name: "Vendas por dia, últimos 30 dias" });

function focusArrow() {
  const button = screen.getByRole("button", { name: THREE });
  act(() => button.focus());
}

function readADay() {
  fireEvent.change(todaySlider(), { target: { value: "28" } });
  expect(arrow()).toBeNull();
}

function stopReading() {
  fireEvent.blur(todaySlider());
  act(() => {
    vi.runAllTimers();
  });
}

/** Without a connection and without a copy, the cards leave the page whole. */
function dropConnection(view: ReturnType<typeof render>) {
  store.copy = { figures: null, goal: { kind: "online-only" }, rhythm: null };
  store.online = false;
  view.rerender(<HomePage />);
  expect(arrow()).toBeNull();
}

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date(NOW),
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  store.copy = null;
  store.online = true;
  store.state = serverState();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o foco depois que a seta de Vendas hoje sai pela leitura de um dia", () => {
  it("a queda da conexão não leva o foco solto ao título", () => {
    const view = render(<HomePage />);
    focusArrow();
    readADay();
    expect(document.activeElement).toBe(title());
    act(() => title().blur());
    dropConnection(view);
    expect(document.activeElement).toBe(document.body);
  });

  it("com o foco de volta na seta, a queda ainda o leva ao título", () => {
    const view = render(<HomePage />);
    focusArrow();
    readADay();
    stopReading();
    focusArrow();
    dropConnection(view);
    expect(document.activeElement).toBe(title());
  });
});
