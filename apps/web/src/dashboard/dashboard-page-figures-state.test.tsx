// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { DashboardPage } from "./dashboard-page";
import { addDays } from "./result-period";
import type { PeriodSummaryState } from "./use-period-summary";

/**
 * What the Resultado says about the figures on screen: the line under the controls and the dimming of the cards. Server
 * figures of the period asked, read again or not, are not "the last confirmed result" and are never dimmed; only the
 * figures of another period, while the asked one loads, are.
 */

const NOW = new Date("2026-10-25T15:00:00.000Z");

const h = vi.hoisted(() => ({ state: null as PeriodSummaryState | null }));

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
    reload: () => undefined,
    state: { error: null, goals: [], isLoading: true },
  }),
}));
vi.mock("./use-period-summary", () => ({
  useComparisonReads: () => ({ comparison: null, salesComparison: null }),
  usePeriodSummary: () => ({
    refresh: () => undefined,
    state: h.state,
  }),
}));

/** October to the 25th, every cost known: the month "Este mês" asks for on the 25th. */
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

/** The same figures, but of September: what is still on screen while October is read. */
function september(): StoredPeriodSummary {
  return { ...october(), period: { from: "2026-09-01", to: "2026-09-30" } };
}

function show(over: Partial<PeriodSummaryState>) {
  h.state = {
    error: null,
    isLoading: false,
    serverFailed: false,
    source: "server",
    summary: october(),
    ...over,
  };
  return render(<DashboardPage />);
}

const statusText = () =>
  document.getElementById("dashboard-updated")?.textContent;
const cardsArea = () =>
  document.querySelector('[class~="motion-full:transition-opacity"]');

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/?screen=dashboard&periodo=este-mes");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the line under the controls of the Resultado", () => {
  it("gives the time of the server's read, not 'Último resultado confirmado', over figures the server just gave", () => {
    show({});
    expect(statusText()).toBe("Atualizado às 12:00");
  });

  it("says 'Último resultado confirmado' over this device's copy", () => {
    show({ source: "cache" });
    expect(statusText()).toContain("Último resultado confirmado: ");
  });
});

describe("the dimming of the figures while another period loads", () => {
  it("leaves the cards at full strength when the same period is read again", () => {
    show({ isLoading: true });
    expect(document.querySelector("[data-stale]")).toBeNull();
    expect(cardsArea()?.getAttribute("class")).not.toContain("opacity-60");
  });

  it("leaves the cards at full strength when the figures are not of the period asked and nothing loads", () => {
    show({ summary: september() });
    expect(document.querySelector("[data-stale]")).toBeNull();
    expect(cardsArea()?.getAttribute("class")).not.toContain("opacity-60");
  });

  it("dims the cards of the period before while the one asked loads, and says which they are", () => {
    show({ isLoading: true, summary: september() });
    expect(document.querySelector("[data-stale]")).not.toBeNull();
    expect(cardsArea()?.getAttribute("class")).toContain("opacity-60");
    expect(statusText()).toContain("Mostrando ");
    expect(statusText()).toContain("até o novo período carregar.");
  });
});
