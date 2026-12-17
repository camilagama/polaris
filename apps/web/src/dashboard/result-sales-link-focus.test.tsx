// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { navigateInApp } from "../app-shell/address";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { DashboardPage } from "./dashboard-page";
import { ResultCardsView } from "./result-cards";
import {
  addDays,
  HISTORY_PERIOD_STATE,
  HISTORY_STATUS_STATE,
} from "./result-period";
import type { PeriodSummaryState } from "./use-period-summary";

/**
 * The arrow of the sales card that opens the Histórico: when it leaves under the focus (the connection drops, the figures
 * come from the device's copy, another period is still loading, or a day is read on the sparkline), the focus goes to the title instead of the body.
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

vi.mock("../app-shell/address", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/address")>()),
  navigateInApp: vi.fn(),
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
    serverFailed: false,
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
const salesLink = () =>
  document.querySelector<HTMLElement>("[data-kpi-sales-link]");
const link = () => {
  const found = salesLink();
  if (!found) {
    throw new Error("the sales arrow is not there");
  }
  return found;
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  h.refresh.mockReset();
  vi.mocked(navigateInApp).mockReset();
  h.result.listeners.clear();
  h.online.listeners.clear();
  h.online.value = true;
  window.history.replaceState(null, "", "/?screen=dashboard&periodo=este-mes");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the focus when the arrow of the sales card leaves", () => {
  it("goes to the title when the connection drops", () => {
    show({});
    act(() => link().focus());
    setOnline(false);
    expect(salesLink()).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("goes to the title when the figures come from the device's copy", () => {
    show({});
    act(() => link().focus());
    setResult(stale());
    expect(salesLink()).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("goes to the title while the figures of another period are loading", () => {
    show({});
    act(() => link().focus());
    setResult({
      isLoading: true,
      summary: {
        ...october(),
        period: { from: "2026-09-01", to: "2026-09-30" },
      } as StoredPeriodSummary,
    });
    expect(salesLink()).toBeNull();
    expect(document.activeElement).toBe(title());
  });

  it("stays on the control the person went to", () => {
    show({});
    act(() => link().focus());
    const refresh = screen.getByRole("button", { name: REFRESH });
    act(() => refresh.focus());
    setOnline(false);
    expect(salesLink()).toBeNull();
    expect(document.activeElement).toBe(refresh);
  });

  it("does not move when nothing had the focus", () => {
    show({});
    setOnline(false);
    expect(salesLink()).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("does not move when the arrow is still there", () => {
    show({});
    act(() => link().focus());
    setResult({});
    expect(document.activeElement).toBe(link());
  });

  it("keeps opening the Histórico", () => {
    show({});
    fireEvent.click(link());
    expect(navigateInApp).toHaveBeenCalledTimes(1);
    expect(navigateInApp).toHaveBeenCalledWith("/sales/history", {
      [HISTORY_PERIOD_STATE]: { from: "2026-10-01", to: "2026-10-25" },
      [HISTORY_STATUS_STATE]: "confirmed",
    });
  });
});

const noop = () => undefined;

function ReadingScreen({ index }: { index: number | null }) {
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        Resultado
      </h1>
      <ResultCardsView
        comparison={null}
        index={index}
        onIndex={noop}
        onOpenSales={noop}
        salesComparison={null}
        summary={october()}
        title={heading}
        today="2026-10-25"
      />
    </>
  );
}

describe("the focus when a day is read on the sparkline", () => {
  it("goes to the title while the day is read, and stays there when the arrow is back", () => {
    const view = render(<ReadingScreen index={null} />);
    act(() => link().focus());
    view.rerender(<ReadingScreen index={3} />);
    expect(salesLink()).toBeNull();
    expect(document.activeElement).toBe(title());
    view.rerender(<ReadingScreen index={null} />);
    expect(salesLink()).not.toBeNull();
    expect(document.activeElement).toBe(title());
  });
});
