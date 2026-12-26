// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A month behind `serverNow`: an address taken from `Date` or from the copy's day would show it. */
const DEVICE_NOW = new Date("2026-11-15T15:00:00.000Z");

const store = vi.hoisted(() => ({ now: 0, online: true, state: {} }));

function summary(from: string, to: string) {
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
    generatedAt: "2026-12-20T15:00:00.000Z",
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

/** What the device kept of December while it was still the month. */
const COPY = {
  figures: {
    before: summary("2026-11-01", "2026-11-30"),
    confirmedAt: "2026-12-20T15:00:00.000Z",
    month: summary("2026-12-01", "2026-12-31"),
    stale: true,
    today: "2026-12-20",
    todayShown: false,
  },
  goal: { kind: "online-only" },
  rhythm: null,
};

vi.mock("./use-home", async (importOriginal) => {
  const nothing = () => undefined;
  return {
    ...(await importOriginal<typeof import("./use-home")>()),
    useHome: () => ({
      online: store.online,
      reads: { goals: false, inventory: false, report: true },
      reload: nothing,
      reloading: false,
      retryFigures: nothing,
      retryGoals: nothing,
      retryRhythm: nothing,
      serverNow: () => store.now,
      state: store.state,
    }),
  };
});
vi.mock("./home-copy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-copy")>()),
  offlineHome: () => COPY,
}));
vi.mock("./use-home-period", () => ({
  useHomePeriod: () => ({
    chosen: false,
    period: { from: "2026-12-01", to: "2026-12-31" },
    refresh: () => undefined,
    source: null,
    state: { isLoading: false },
    today: "2026-12-20",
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
vi.mock("./home-period-row", () => ({
  HomePeriodNotes: () => null,
  HomePeriodPicker: () => null,
}));

const { HomePage } = await import("./home-page");

const HIDDEN = { status: "hidden" } as const;

const stateOf = (figures: unknown) => ({
  checklist: HIDDEN,
  copyRefused: false,
  figures,
  goals: HIDDEN,
  inventory: HIDDEN,
  rhythm: HIDDEN,
  sessionRefused: false,
  stock: HIDDEN,
});

const href = (name: string) =>
  screen.getByRole("link", { name }).getAttribute("href");

beforeEach(() => {
  vi.useFakeTimers({ now: DEVICE_NOW, toFake: ["Date"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe.each([
  ["sem conexão", false, { status: "loading" }],
  [
    "com a cópia no lugar da leitura que falhou",
    true,
    { retryable: true, status: "error" },
  ],
])("o link sobre a cópia do aparelho, %s", (_name, online, figures) => {
  it.each([
    ["em 31/12 às 23h de São Paulo", "2027-01-01T02:00:00.000Z", "/dashboard"],
    [
      "em 01/01 à 0h30 de São Paulo",
      "2027-01-01T03:30:00.000Z",
      "/dashboard?periodo=mes-passado",
    ],
    [
      "já em fevereiro",
      "2027-02-02T15:00:00.000Z",
      "/dashboard?de=2026-12-01&ate=2026-12-31",
    ],
  ])(
    "a cópia de dezembro, %s: o cartão e o gráfico abrem dezembro",
    (_when, now, address) => {
      store.now = Date.parse(now);
      store.online = online;
      store.state = stateOf(figures);
      render(<HomePage />);
      expect(href("Resultado estimado")).toBe(address);
      expect(href("Ver o resultado")).toBe(address);
    }
  );
});
