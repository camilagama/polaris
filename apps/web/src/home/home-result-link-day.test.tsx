// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeriodPreset } from "../dashboard/result-period";

const NOW = new Date("2026-12-15T15:00:00.000Z");

function summary(from: string, to: string, generatedAt: string) {
  return {
    cards: {
      marginPercent: "70.00",
      netSales: "20.00",
      operatingResult: "15.00",
      salesCount: 1,
      ticket: "20.00",
    },
    daily: [
      {
        costs: "5.00",
        date: from,
        netSales: "20.00",
        operatingExpenses: "0.00",
        operatingResult: "15.00",
        salesCount: 1,
      },
    ],
    generatedAt,
    period: { from, to },
    quality: {
      itemLines: 1,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      salesCount: 1,
    },
    topProducts: [],
  };
}

/** November as it was read while it was still the month: what the device keeps of it. */
const NOVEMBER = summary(
  "2026-11-01",
  "2026-11-30",
  "2026-11-20T15:00:00.000Z"
);

const STATE = {
  checklist: { status: "hidden" },
  figures: {
    data: {
      before: summary("2026-11-01", "2026-11-30", NOW.toISOString()),
      month: summary("2026-12-01", "2026-12-31", NOW.toISOString()),
      today: "2026-12-15",
    },
    status: "ready",
  },
  goals: { status: "hidden" },
  inventory: { status: "hidden" },
  rhythm: { status: "hidden" },
  sessionRefused: false,
  stock: { status: "hidden" },
};

vi.mock("./use-home", async (importOriginal) => {
  const nothing = () => undefined;
  return {
    ...(await importOriginal<typeof import("./use-home")>()),
    useHome: () => ({
      online: true,
      reads: { goals: false, inventory: false, report: true },
      reload: nothing,
      reloading: false,
      retryFigures: nothing,
      retryGoals: nothing,
      retryRhythm: nothing,
      serverNow: () => NOW.getTime(),
      state: STATE,
    }),
  };
});

vi.mock("../dashboard/use-period-summary", () => ({
  useComparisonReads: () => ({ comparison: null, salesComparison: null }),
  usePeriodSummary: () => ({
    refresh: () => undefined,
    state: {
      error: null,
      isLoading: false,
      serverFailed: true,
      source: "cache",
      summary: NOVEMBER,
    },
  }),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
    organizations: [{ id: "org-a" }],
  }),
}));
vi.mock("./use-first-steps-memory", () => ({
  useFirstStepsMemory: () => "sold",
}));
vi.mock("./closed-store-line", () => ({
  ClosedStoreLine: () => null,
  ReopenedNotice: () => null,
}));
vi.mock("./home-rhythm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-rhythm")>()),
  RhythmBlock: () => null,
}));
vi.mock("./home-period-row", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-period-row")>()),
  HomePeriodPicker: ({
    onPreset,
  }: {
    onPreset: (preset: PeriodPreset) => void;
  }) => {
    const pickLastMonth = () => onPreset("last-month");
    return (
      <button onClick={pickLastMonth} type="button">
        Escolher mês passado
      </button>
    );
  },
}));

const { HomePage } = await import("./home-page");

const href = (name: string) =>
  screen.getByRole("link", { name }).getAttribute("href");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o endereço do Resultado a partir do Início", () => {
  it("num mês já encerrado, lido enquanto era o mês corrente, abre 'Mês passado' e não o mês de agora", () => {
    render(<HomePage />);
    expect(href("Resultado estimado")).toBe("/dashboard");
    expect(href("Ver o resultado")).toBe("/dashboard");

    fireEvent.click(
      screen.getByRole("button", { name: "Escolher mês passado" })
    );

    expect(href("Resultado estimado")).toBe("/dashboard?periodo=mes-passado");
    expect(href("Ver o resultado")).toBe("/dashboard?periodo=mes-passado");
  });
});
