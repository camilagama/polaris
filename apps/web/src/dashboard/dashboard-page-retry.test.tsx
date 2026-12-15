// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { DashboardPage } from "./dashboard-page";
import { addDays } from "./result-period";
import type { PeriodSummaryState } from "./use-period-summary";

/**
 * "Tentar novamente" of the Resultado: the focus goes to the title when the notice leaves under it (both tabs, one
 * title), and the notice over the device's copy keeps its button off while the read is under way.
 */

interface GoalsState {
  error: string | null;
  goals: never[];
  isLoading: boolean;
}

interface Store<T> {
  listeners: Set<() => void>;
  value: T;
}

const h = vi.hoisted(() => ({
  goals: {
    listeners: new Set<() => void>(),
    value: null as unknown,
  } as Store<unknown>,
  goalsReload: vi.fn(),
  refresh: vi.fn(),
  result: {
    listeners: new Set<() => void>(),
    value: null as unknown,
  } as Store<unknown>,
}));

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));
vi.mock("../offline/runtime/runtime-context", () => ({
  useRuntimeSnapshot: () => null,
}));
vi.mock("./use-goals", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useGoals: () => ({
      reload: h.goalsReload,
      state: useSyncExternalStore(
        (listener) => {
          h.goals.listeners.add(listener);
          return () => h.goals.listeners.delete(listener);
        },
        () => h.goals.value
      ),
    }),
  };
});
vi.mock("./use-period-summary", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useComparisonReads: () => ({ comparison: null, salesComparison: null }),
    usePeriodSummary: () => ({
      refresh: h.refresh,
      state: useSyncExternalStore(
        (listener) => {
          h.result.listeners.add(listener);
          return () => h.result.listeners.delete(listener);
        },
        () => h.result.value
      ),
    }),
  };
});

const NOW = new Date("2026-10-25T15:00:00.000Z");
const RETRY = "Tentar novamente";
const METAS_TAB = /Metas/;
const REFRESH = /Atualizar/;
const REFRESH_GOALS = /Atualizar metas/;
const READ_FAILED = "Não deu para carregar o resultado.";
const GOALS_FAILED = "Não deu para carregar as metas.";

function october(): StoredPeriodSummary {
  return {
    cards: {
      items: 25,
      marginPercent: "41.20",
      netSales: "1250.00",
      operatingResult: "1000.00",
      salesCount: 25,
      ticket: "50.00",
    },
    chain: {
      anticipationFees: "0.00",
      cogs: "250.00",
      commercialSurcharges: "0.00",
      contributionMargin: "1000.00",
      discounts: "0.00",
      estimatedOperatingResult: "1000.00",
      grossProfit: "1000.00",
      grossSales: "1250.00",
      linkedExpenses: "0.00",
      netSales: "1250.00",
      operatingExpenses: "0.00",
      processingFees: "0.00",
      returns: "0.00",
    },
    daily: Array.from({ length: 31 }, (_, index) => {
      const sold = index < 25;
      return {
        costs: sold ? "10.00" : "0.00",
        date: addDays("2026-10-01", index),
        netSales: sold ? "50.00" : "0.00",
        operatingExpenses: "0.00",
        operatingResult: sold ? "40.00" : "0.00",
        salesCount: sold ? 1 : 0,
      };
    }),
    generatedAt: "2026-10-25T15:00:00.000Z",
    period: { from: "2026-10-01", to: "2026-10-31" },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 25,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 25,
    },
  } as unknown as StoredPeriodSummary;
}

function setResult(over: Partial<PeriodSummaryState>) {
  h.result.value = {
    error: null,
    isLoading: false,
    serverFailed: false,
    source: "server",
    summary: october(),
    ...over,
  };
  act(() => {
    for (const listener of h.result.listeners) {
      listener();
    }
  });
}

function setGoals(over: Partial<GoalsState>) {
  h.goals.value = { error: null, goals: [], isLoading: false, ...over };
  act(() => {
    for (const listener of h.goals.listeners) {
      listener();
    }
  });
}

function show(
  result: Partial<PeriodSummaryState>,
  goals: Partial<GoalsState> = {}
) {
  h.result.value = {
    error: null,
    isLoading: false,
    serverFailed: false,
    source: "server",
    summary: october(),
    ...result,
  };
  h.goals.value = { error: null, goals: [], isLoading: false, ...goals };
  return render(<DashboardPage />);
}

const title = () =>
  screen.getByRole("heading", { level: 1, name: "Resultado" });
const retry = () => screen.getByRole("button", { name: RETRY });

function openGoalsTab() {
  fireEvent.click(screen.getByRole("tab", { name: METAS_TAB }));
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  h.refresh.mockReset();
  h.goalsReload.mockReset();
  h.result.listeners.clear();
  h.goals.listeners.clear();
  window.history.replaceState(null, "", "/?screen=dashboard&periodo=este-mes");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the focus when the retry notice of the Resumo leaves", () => {
  it("goes to the title while the read is under way, and stays there when the figures arrive", () => {
    show({ error: READ_FAILED });
    act(() => retry().focus());
    expect(document.activeElement).toBe(retry());
    setResult({ isLoading: true });
    expect(document.activeElement).toBe(title());
    setResult({});
    expect(document.activeElement).toBe(title());
  });

  it("stays where the person went when the notice leaves", () => {
    show({ error: READ_FAILED });
    act(() => retry().focus());
    const refresh = screen.getByRole("button", { name: REFRESH });
    act(() => refresh.focus());
    setResult({ isLoading: true });
    expect(document.activeElement).toBe(refresh);
  });

  it("does not move when the screen opens with the notice or the read fails again", () => {
    show({ error: READ_FAILED });
    expect(document.activeElement).toBe(document.body);
    setResult({ isLoading: true });
    setResult({ error: READ_FAILED });
    setResult({});
    expect(document.activeElement).toBe(document.body);
  });

  it("does not move when the tab changes", () => {
    show({ error: READ_FAILED }, { error: GOALS_FAILED });
    openGoalsTab();
    expect(document.activeElement).not.toBe(title());
    fireEvent.click(screen.getByRole("tab", { name: "Resumo" }));
    expect(document.activeElement).not.toBe(title());
  });
});

describe("the focus when the retry notice of the Metas leaves", () => {
  it("goes to the title while the goals are read", () => {
    show({}, { error: GOALS_FAILED });
    openGoalsTab();
    act(() => retry().focus());
    setGoals({ isLoading: true });
    expect(document.activeElement).toBe(title());
    setGoals({});
    expect(document.activeElement).toBe(title());
  });

  it("stays where the person went when the notice leaves", () => {
    show({}, { error: GOALS_FAILED });
    openGoalsTab();
    act(() => retry().focus());
    const refresh = screen.getByRole("button", { name: REFRESH_GOALS });
    act(() => refresh.focus());
    setGoals({ isLoading: true });
    expect(document.activeElement).toBe(refresh);
  });

  it("is not moved by the notice of the Resumo", () => {
    show({ error: READ_FAILED }, { error: GOALS_FAILED });
    act(() => retry().focus());
    setGoals({ isLoading: true });
    setGoals({});
    expect(document.activeElement).toBe(retry());
  });
});

describe("the retry button of the notice over the device's copy", () => {
  const stale = (over: Partial<PeriodSummaryState> = {}) =>
    ({
      serverFailed: true,
      source: "cache",
      ...over,
    }) satisfies Partial<PeriodSummaryState>;

  it("is marked off but keeps the focus while the read is under way, and a second touch does not read again", () => {
    show(stale());
    act(() => retry().focus());
    fireEvent.click(retry());
    expect(h.refresh).toHaveBeenCalledTimes(1);
    setResult(stale({ isLoading: true }));
    expect(retry().getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(retry());
    fireEvent.click(retry());
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });

  it("works again after the read fails again", () => {
    show(stale({ isLoading: true }));
    setResult(stale());
    expect(retry().hasAttribute("aria-disabled")).toBe(false);
    fireEvent.click(retry());
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });
});
