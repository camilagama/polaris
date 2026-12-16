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
 * "Tentar novamente" of the notice over the device's copy: when the figures arrive, or the connection drops and the
 * button leaves, the focus goes to the title instead of the body.
 */

interface Store<T> {
  listeners: Set<() => void>;
  value: T;
}

const h = vi.hoisted(() => ({
  online: {
    listeners: new Set<() => void>(),
    value: true,
  } as Store<boolean>,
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
vi.mock("../lib/browser-connection", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useConnectionOnline: () =>
      useSyncExternalStore(
        (listener) => {
          h.online.listeners.add(listener);
          return () => h.online.listeners.delete(listener);
        },
        () => h.online.value
      ),
  };
});
vi.mock("../offline/runtime/runtime-context", () => ({
  useRuntimeSnapshot: () => null,
}));
vi.mock("./use-goals", () => ({
  useGoals: () => ({
    reload: vi.fn(),
    state: { error: null, goals: [], isLoading: false },
  }),
}));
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
const REFRESH = /Atualizar/;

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

function notify(store: Store<unknown>) {
  act(() => {
    for (const listener of store.listeners) {
      listener();
    }
  });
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
  notify(h.result);
}

function setOnline(value: boolean) {
  h.online.value = value;
  notify(h.online);
}

const stale = (over: Partial<PeriodSummaryState> = {}) =>
  ({
    serverFailed: true,
    source: "cache",
    ...over,
  }) satisfies Partial<PeriodSummaryState>;

function show(result: Partial<PeriodSummaryState>) {
  h.result.value = {
    error: null,
    isLoading: false,
    serverFailed: false,
    source: "server",
    summary: october(),
    ...result,
  };
  return render(<DashboardPage />);
}

const title = () =>
  screen.getByRole("heading", { level: 1, name: "Resultado" });
const retry = () => screen.getByRole("button", { name: RETRY });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  h.refresh.mockReset();
  h.result.listeners.clear();
  h.online.listeners.clear();
  h.online.value = true;
  window.history.replaceState(null, "", "/?screen=dashboard&periodo=este-mes");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the focus when the retry button of the device's copy leaves", () => {
  it("goes to the title when the figures arrive from the server", () => {
    show(stale());
    act(() => retry().focus());
    fireEvent.click(retry());
    setResult(stale({ isLoading: true }));
    expect(document.activeElement).toBe(retry());
    setResult({});
    expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("stays on the button while the read is under way and when it fails again", () => {
    show(stale());
    act(() => retry().focus());
    setResult(stale({ isLoading: true }));
    expect(document.activeElement).toBe(retry());
    setResult(stale());
    expect(document.activeElement).toBe(retry());
  });

  it("goes to the title when the connection drops and the notice loses the button", () => {
    show(stale());
    act(() => retry().focus());
    setOnline(false);
    expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("stays on the control the person went to", () => {
    show(stale());
    act(() => retry().focus());
    const refresh = screen.getByRole("button", { name: REFRESH });
    act(() => refresh.focus());
    setResult({});
    expect(document.activeElement).toBe(refresh);
  });

  it("does not move when the screen opens with the notice or the figures arrive without the button focused", () => {
    show(stale());
    expect(document.activeElement).toBe(document.body);
    setResult({});
    expect(document.activeElement).toBe(document.body);
  });

  it("does not move when the tab changes", () => {
    show(stale());
    act(() => retry().focus());
    fireEvent.click(screen.getByRole("tab", { name: "Metas" }));
    expect(document.activeElement).not.toBe(title());
    fireEvent.click(screen.getByRole("tab", { name: "Resumo" }));
    expect(document.activeElement).not.toBe(title());
  });
});
