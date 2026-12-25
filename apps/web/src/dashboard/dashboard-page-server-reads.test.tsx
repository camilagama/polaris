// @vitest-environment happy-dom
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { markPeriodSummaryStale } from "../lib/period-summary-stale";
import { DashboardPage } from "./dashboard-page";
import { addDays } from "./result-period";

// drawing the whole screen on a busy machine takes longer than the 1 s and 5 s defaults
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 20_000 });

/** Which reads the Resultado asks of the server, and when. */

const h = vi.hoisted(() => ({
  dailySales: vi.fn(),
  periodSummary: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    report: { dailySales: h.dailySales, periodSummary: h.periodSummary },
  },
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
    reload: () => undefined,
    state: { error: null, goals: [], isLoading: true },
  }),
}));

const OCTOBER = { from: "2026-10-01", to: "2026-10-31" };
const METAS_TAB = /Metas/;
const SUMMARY_TAB = "Resumo";

function october() {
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
        date: addDays(OCTOBER.from, index),
        netSales: sold ? "50.00" : "0.00",
        operatingExpenses: "0.00",
        operatingResult: sold ? "40.00" : "0.00",
        salesCount: sold ? 1 : 0,
      };
    }),
    generatedAt: "2026-10-25T15:00:00.000Z",
    period: OCTOBER,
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
  };
}

const readsOfOctober = () =>
  h.periodSummary.mock.calls.filter(([input]) => input.from === OCTOBER.from)
    .length;

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-10-25T15:00:00.000Z"),
    toFake: ["Date"],
  });
  h.dailySales.mockReset();
  h.periodSummary.mockReset();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/?screen=dashboard&periodo=este-mes");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Resultado: as leituras do servidor", () => {
  it("não pede o período anterior antes de o servidor responder o período da tela", async () => {
    h.periodSummary.mockReturnValue(new Promise(() => undefined));
    h.dailySales.mockReturnValue(new Promise(() => undefined));
    render(<DashboardPage />);

    await waitFor(() => expect(readsOfOctober()).toBe(1));

    expect(h.periodSummary).toHaveBeenCalledTimes(1);
    expect(h.dailySales).not.toHaveBeenCalled();
  });

  it("uma escrita com as Metas na frente só relê o resultado quando o Resumo volta", async () => {
    h.periodSummary.mockImplementation((input) =>
      input.from === OCTOBER.from
        ? Promise.resolve(october())
        : new Promise(() => undefined)
    );
    h.dailySales.mockReturnValue(new Promise(() => undefined));
    render(<DashboardPage />);
    await screen.findByText("Como chegamos a este resultado");
    expect(readsOfOctober()).toBe(1);

    fireEvent.click(screen.getByRole("tab", { name: METAS_TAB }));
    act(markPeriodSummaryStale);
    expect(readsOfOctober()).toBe(1);

    fireEvent.click(screen.getByRole("tab", { name: SUMMARY_TAB }));
    await waitFor(() => expect(readsOfOctober()).toBe(2));
  });
});
