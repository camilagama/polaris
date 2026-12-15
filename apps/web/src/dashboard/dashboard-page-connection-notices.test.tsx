// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { DashboardPage } from "./dashboard-page";
import { addDays } from "./result-period";
import type { PeriodSummaryState } from "./use-period-summary";

/**
 * What the Resultado offers by the state of the connection and of the read: the notice over this device's copy (with "Tentar
 * novamente" only when the connection is there and the server failed) and the sales card as a link to the Histórico (only
 * over the server's figures, with a connection).
 */

const NOW = new Date("2026-10-25T15:00:00.000Z");

const h = vi.hoisted(() => ({
  online: true,
  state: null as PeriodSummaryState | null,
}));

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => h.online,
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

function show(online: boolean, over: Partial<PeriodSummaryState>) {
  h.online = online;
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

const OFFLINE_TITLE = "Sem contato com o Polaris.";
const STALE_TITLE = "Não deu para atualizar";
const salesLink = () => document.querySelector("[data-kpi-sales-link]");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.history.replaceState(null, "", "/?screen=dashboard&periodo=este-mes");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the notice over this device's copy of the Resultado", () => {
  it("is not there over figures the server just gave", () => {
    show(true, {});
    expect(screen.queryByText(OFFLINE_TITLE)).toBeNull();
    expect(screen.queryByText(STALE_TITLE)).toBeNull();
  });

  it("says 'Sem contato com o Polaris.' with no way to try again when the server did not fail", () => {
    show(true, { source: "cache" });
    expect(screen.getByText(OFFLINE_TITLE)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
  });

  it("offers 'Tentar novamente' when there is a connection and the server failed", () => {
    show(true, { serverFailed: true, source: "cache" });
    expect(screen.getByText(STALE_TITLE)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
  });

  it("offers no retry with no connection, whatever the last read was", () => {
    show(false, { serverFailed: true, source: "cache" });
    expect(screen.getByText(OFFLINE_TITLE)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
  });
});

describe("the sales card as a link to the Histórico", () => {
  it("is a link over the server's figures with a connection", () => {
    show(true, {});
    expect(salesLink()).not.toBeNull();
  });

  it("is only the count with no connection, even over figures the server gave", () => {
    show(false, {});
    expect(salesLink()).toBeNull();
  });

  it("is only the count over this device's copy, even with a connection", () => {
    show(true, { source: "cache" });
    expect(salesLink()).toBeNull();
  });
});
