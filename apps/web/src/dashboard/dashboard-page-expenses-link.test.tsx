// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { STORE_TODAY_TICK_MS } from "../lib/use-store-today";
import { DashboardPage } from "./dashboard-page";
import type { Period } from "./result-period";

const h = vi.hoisted(() => ({ state: null as unknown }));

vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));
vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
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
  usePeriodSummary: () => ({ refresh: () => undefined, state: h.state }),
}));

const NAME = { name: "Ver despesas" };

function summary(period: Period, generatedAt: string): StoredPeriodSummary {
  return {
    cards: {
      items: 5,
      marginPercent: "40.00",
      netSales: "250.00",
      operatingResult: "100.00",
      salesCount: 5,
      ticket: "50.00",
    },
    chain: {
      anticipationFees: "0.00",
      cogs: "150.00",
      commercialSurcharges: "0.00",
      contributionMargin: "100.00",
      discounts: "0.00",
      estimatedOperatingResult: "100.00",
      grossProfit: "100.00",
      grossSales: "250.00",
      linkedExpenses: "0.00",
      netSales: "250.00",
      operatingExpenses: "0.00",
      processingFees: "0.00",
      returns: "0.00",
    },
    daily: [],
    generatedAt,
    period,
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 5,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 5,
    },
  };
}

/** The figures on screen are of `period`, read at `generatedAt`; the clock of the device says `now`. */
function show(
  now: string,
  period: Period,
  { generatedAt = now, source = "server" as "cache" | "server" } = {}
) {
  vi.useFakeTimers({
    now: new Date(now),
    toFake: ["Date", "setInterval", "clearInterval"],
  });
  h.state = {
    error: null,
    isLoading: false,
    serverFailed: false,
    source,
    summary: summary(period, generatedAt),
  };
  window.history.replaceState(null, "", "/dashboard");
  render(
    <StaticOrganizationProvider
      organization={{
        id: "0199c2d0-0000-7000-8000-00000000a001",
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <DashboardPage />
    </StaticOrganizationProvider>
  );
}

const href = () => screen.getByRole("link", NAME).getAttribute("href");

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("\u201cVer despesas\u201d opens the month of the figures of the Resultado", () => {
  it("a past month goes in the address", () => {
    show("2026-11-10T15:00:00.000Z", { from: "2026-09-01", to: "2026-09-30" });
    expect(href()).toBe("/expenses?mes=2026-09");
  });

  it("days of one past month give that month", () => {
    show("2026-11-10T15:00:00.000Z", { from: "2026-10-05", to: "2026-10-07" });
    expect(href()).toBe("/expenses?mes=2026-10");
  });

  it("the current month is Despesas as the menu opens it", () => {
    show("2026-11-10T15:00:00.000Z", { from: "2026-11-01", to: "2026-11-10" });
    expect(href()).toBe("/expenses");
  });

  it("a period across two months has no month to ask for", () => {
    show("2026-11-10T15:00:00.000Z", { from: "2026-09-12", to: "2026-10-11" });
    expect(href()).toBe("/expenses");
  });

  it("the current month is the one of the store's zone, not of UTC", () => {
    // 23:30 of 31 October in São Paulo, already November in UTC
    show("2026-11-01T02:30:00.000Z", { from: "2026-10-01", to: "2026-10-31" });
    expect(href()).toBe("/expenses");
  });

  it("the current month is the one of the clock now, not of the day the kept figures were read", () => {
    show(
      "2026-11-02T15:00:00.000Z",
      { from: "2026-10-01", to: "2026-10-31" },
      { generatedAt: "2026-10-31T15:00:00.000Z", source: "cache" }
    );
    expect(href()).toBe("/expenses?mes=2026-10");
  });

  it("the clock rules the current month even when the server's answer is still of the day before", () => {
    show(
      "2026-11-02T15:00:00.000Z",
      { from: "2026-10-01", to: "2026-10-31" },
      { generatedAt: "2026-10-31T15:00:00.000Z" }
    );
    expect(href()).toBe("/expenses?mes=2026-10");
  });

  it("follows the turn of the month with the screen open", () => {
    show("2026-11-01T02:59:00.000Z", { from: "2026-10-01", to: "2026-10-31" });
    expect(href()).toBe("/expenses");
    act(() => {
      vi.advanceTimersByTime(2 * STORE_TODAY_TICK_MS);
    });
    expect(href()).toBe("/expenses?mes=2026-10");
  });
});
