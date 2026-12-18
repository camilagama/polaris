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
 * The figures of the Resumo leave on their own (the read comes back with no data, or fails with nothing to keep): the
 * focus that was inside them goes to the title, not to the body.
 */

interface Store<T> {
  listeners: Set<() => void>;
  value: T;
}

const h = vi.hoisted(() => ({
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
const PERIOD = /^Período: /;
const MISSING = "Ver o que falta";
const EXPENSES = "Ver despesas";
const CHAIN_HELP = "Sobre Como chegamos a este resultado: o que é";

function october(
  quality: Partial<StoredPeriodSummary["quality"]> = {}
): StoredPeriodSummary {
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
      ...quality,
    },
  } as unknown as StoredPeriodSummary;
}

function withoutSales(): StoredPeriodSummary {
  const base = october();
  return {
    ...base,
    cards: {
      ...base.cards,
      items: 0,
      salesCount: 0,
    },
    daily: (base.daily ?? []).map((day) => ({
      ...day,
      costs: "0.00",
      netSales: "0.00",
      operatingResult: "0.00",
      salesCount: 0,
    })),
    quality: {
      ...base.quality,
      itemLines: 0,
      level: "no_data",
      salesCount: 0,
    },
  } as unknown as StoredPeriodSummary;
}

function partial(): StoredPeriodSummary {
  return october({
    itemLinesWithUnknownCost: 5,
    level: "partial",
    missing: ["item_cost"],
  } as never);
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

function show(result: Partial<PeriodSummaryState> = {}) {
  h.result.value = {
    error: null,
    isLoading: false,
    serverFailed: false,
    source: "server",
    summary: partial(),
    ...result,
  };
  return render(<DashboardPage />);
}

const title = () =>
  screen.getByRole("heading", { level: 1, name: "Resultado" });

const CONTROLS: [string, () => HTMLElement][] = [
  [
    "the (i) of a block",
    () => screen.getByRole("button", { name: CHAIN_HELP }),
  ],
  ["Ver o que falta", () => screen.getByRole("button", { name: MISSING })],
  ["Ver despesas", () => screen.getByRole("link", { name: EXPENSES })],
];

const GONE: [string, Partial<PeriodSummaryState>][] = [
  ["the new read has no data", { summary: withoutSales() }],
  [
    "the read fails with no figure to keep",
    { error: "Não foi possível ler o resultado.", summary: null },
  ],
];

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  h.refresh.mockReset();
  h.result.listeners.clear();
  window.history.replaceState(null, "", "/?screen=dashboard&periodo=este-mes");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the focus when the figures of the Resumo leave", () => {
  for (const [gone, over] of GONE) {
    for (const [name, control] of CONTROLS) {
      it(`goes to the title from ${name} when ${gone}`, () => {
        show();
        act(() => control().focus());
        expect(document.activeElement).toBe(control());
        setResult(over);
        expect(screen.queryByRole("button", { name: MISSING })).toBeNull();
        expect(document.activeElement).toBe(title());
      });
    }

    it(`stays on the control outside the figures when ${gone}`, () => {
      show();
      const refresh = screen.getByRole("button", { name: REFRESH });
      act(() => refresh.focus());
      setResult(over);
      expect(document.activeElement).toBe(refresh);
    });

    it(`keeps the focus on the period button when ${gone}, and when the figures return`, () => {
      show();
      const period = screen.getByRole("button", { name: PERIOD });
      act(() => period.focus());
      setResult(over);
      expect(document.activeElement).toBe(period);
      setResult({ summary: partial() });
      expect(document.activeElement).toBe(period);
    });

    it(`stays on the tab when ${gone}`, () => {
      show();
      const tab = screen.getByRole("tab", { name: "Resumo" });
      act(() => tab.focus());
      setResult(over);
      expect(document.activeElement).toBe(tab);
    });

    it(`stays on the control the person went to after the figures when ${gone}`, () => {
      show();
      act(() => screen.getByRole("link", { name: EXPENSES }).focus());
      const refresh = screen.getByRole("button", { name: REFRESH });
      act(() => refresh.focus());
      setResult(over);
      expect(document.activeElement).toBe(refresh);
    });

    it(`does not move when the focus was on the body when ${gone}`, () => {
      show();
      setResult(over);
      expect(document.activeElement).toBe(document.body);
    });
  }

  it("does not move when the figures change and the control stays", () => {
    show();
    act(() => screen.getByRole("link", { name: EXPENSES }).focus());
    setResult({ summary: october() });
    expect(document.activeElement).toBe(
      screen.getByRole("link", { name: EXPENSES })
    );
    setResult({ isLoading: true, summary: partial() });
    expect(document.activeElement).toBe(
      screen.getByRole("link", { name: EXPENSES })
    );
  });

  it("does not take the focus a second time once it was handed to the title", () => {
    show();
    act(() => screen.getByRole("link", { name: EXPENSES }).focus());
    setResult({ summary: withoutSales() });
    expect(document.activeElement).toBe(title());
    const refresh = screen.getByRole("button", { name: REFRESH });
    act(() => refresh.focus());
    setResult({ summary: october() });
    setResult({ summary: withoutSales() });
    expect(document.activeElement).toBe(refresh);
  });

  it("does not move when the tab changes", () => {
    show();
    const expenses = screen.getByRole("link", { name: EXPENSES });
    act(() => expenses.focus());
    fireEvent.click(screen.getByRole("tab", { name: "Metas" }));
    expect(document.activeElement).toBe(expenses);
  });
});
