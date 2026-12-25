// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { DashboardPage } from "./dashboard-page";
import { addDays } from "./result-period";
import type { PeriodSummaryState } from "./use-period-summary";

/**
 * What the Resultado shows in each state of its read: the line under the controls, the time beside the title, the
 * skeleton, the failed read and the empty period.
 */

const NOW = new Date("2026-10-25T15:00:00.000Z");

const h = vi.hoisted(() => ({
  refresh: vi.fn(),
  state: null as PeriodSummaryState | null,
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
vi.mock("./use-period-summary", () => ({
  useComparisonReads: () => ({ comparison: null, salesComparison: null }),
  usePeriodSummary: () => ({ refresh: h.refresh, state: h.state }),
}));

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

const statusLine = () => document.getElementById("dashboard-updated");
const header = () => document.querySelector("header")?.textContent;
const LOADING_TEXT = "Carregando o resultado…";
const METAS_TAB = /Metas/;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  h.refresh.mockReset();
  window.history.replaceState(null, "", "/?screen=dashboard&periodo=este-mes");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Resultado: a linha sob os controles", () => {
  it("'Atualizando…' é só para o leitor de tela sobre números do servidor, e aparece sobre a cópia do aparelho", () => {
    show({ isLoading: true });
    expect(statusLine()?.textContent).toBe("Atualizando…");
    expect(statusLine()?.classList.contains("sr-only")).toBe(true);
    cleanup();

    show({ isLoading: true, source: "cache" });
    expect(statusLine()?.textContent).toBe("Atualizando…");
    expect(statusLine()?.classList.contains("sr-only")).toBe(false);
  });
});

describe("Resultado: a hora ao lado do título", () => {
  it("não aparece sobre a cópia do aparelho, que não é uma leitura de agora do servidor", () => {
    show({ source: "cache" });
    expect(header()).not.toContain("Atualizado");
  });

  it("é só do Resumo: a aba Metas não leva a hora da leitura do resultado", () => {
    show({});
    expect(header()).toContain("Atualizado às 12:00");
    fireEvent.click(screen.getByRole("tab", { name: METAS_TAB }));
    expect(header()).not.toContain("Atualizado");
  });
});

describe("Resultado: a primeira leitura", () => {
  it("guarda no esqueleto da cadeia o lugar de 'Ver despesas' para quem registra despesa", () => {
    show({ isLoading: true, source: null, summary: null });
    const chainHeader = document
      .getElementById("dashboard-chain-title")
      ?.closest('[data-slot="block-header"]');
    expect(
      chainHeader?.querySelectorAll('[data-slot="skeleton"]')
    ).toHaveLength(1);
  });

  it("marca a área dos números como ocupada enquanto lê, e não depois", () => {
    show({ isLoading: true, source: null, summary: null });
    const area = () => document.querySelector("div[aria-busy].grid");
    expect(area()?.textContent).toContain(LOADING_TEXT);
    expect(area()?.getAttribute("aria-busy")).toBe("true");
    cleanup();

    show({});
    expect(area()?.getAttribute("aria-busy")).toBe("false");
  });

  it("quando falha, sai o 'Carregando' e 'Tentar novamente' lê de novo", () => {
    show({
      error: "Não deu para carregar o resultado.",
      serverFailed: true,
      source: null,
      summary: null,
    });
    expect(screen.queryByText(LOADING_TEXT)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });
});

describe("Resultado: período sem venda nem despesa", () => {
  it("oferece Nova venda e Nova despesa a quem registra despesa", () => {
    const empty = october();
    show({
      summary: { ...empty, quality: { ...empty.quality, level: "no_data" } },
    });
    const panel = within(screen.getByRole("tabpanel"));
    expect(panel.getByRole("link", { name: "Nova venda" })).toBeTruthy();
    expect(
      panel.getByRole("link", { name: "Nova despesa" }).getAttribute("href")
    ).toBe("/expenses");
  });
});
