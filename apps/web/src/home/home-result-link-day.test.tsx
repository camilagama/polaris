// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeriodPreset } from "../dashboard/result-period";

const NOW = new Date("2026-12-15T15:00:00.000Z");
/** A month behind the server's: the address never takes its day from the device's clock. */
const DEVICE_NOW = new Date("2026-11-15T15:00:00.000Z");

const server = vi.hoisted(() => ({ now: 0 }));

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
      serverNow: () => server.now,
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
  vi.useFakeTimers({ now: DEVICE_NOW, toFake: ["Date"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o endereço do Resultado a partir do Início", () => {
  // November, read while it was still the month, on the screen as "Mês passado"
  it.each([
    [
      "já em dezembro",
      "2026-12-15T15:00:00.000Z",
      "/dashboard?periodo=mes-passado",
    ],
    [
      "em 31/12 às 23h de São Paulo",
      "2027-01-01T02:00:00.000Z",
      "/dashboard?periodo=mes-passado",
    ],
    [
      "em 01/01 à 0h30 de São Paulo",
      "2027-01-01T03:30:00.000Z",
      "/dashboard?de=2026-11-01&ate=2026-11-30",
    ],
  ])(
    "%s, o atalho vale para o dia da loja pelo relógio do servidor",
    (_name, now, address) => {
      server.now = Date.parse(now);
      render(<HomePage />);
      expect(href("Resultado estimado")).toBe("/dashboard");
      expect(href("Ver o resultado")).toBe("/dashboard");

      fireEvent.click(
        screen.getByRole("button", { name: "Escolher mês passado" })
      );

      expect(href("Resultado estimado")).toBe(address);
      expect(href("Ver o resultado")).toBe(address);
    }
  );
});
