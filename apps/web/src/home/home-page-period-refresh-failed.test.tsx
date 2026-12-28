// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeriodPreset } from "../dashboard/result-period";
import type { HomeState } from "./use-home";

/**
 * The Início with a period chosen, when reading it again fails with its figures on screen: the line beside the picker
 * says the update failed. The read of the period is the real one (`use-home-period`): only the server is faked.
 */

const mocks = vi.hoisted(() => ({
  periodSummary: vi.fn(),
}));

vi.mock("../lib/browser-connection", () => ({
  browserConnection: { isOnline: () => true, mayRetryRead: () => false },
  useConnectionOnline: () => true,
}));
vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
  useRuntimeSnapshot: () => null,
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    report: {
      dailySales: () => Promise.reject(new Error("sem comparação")),
      periodSummary: (input: unknown) => mocks.periodSummary(input),
    },
  },
}));
vi.mock("./use-home", async (importOriginal) => {
  const original = await importOriginal<typeof import("./use-home")>();
  const nothing = () => undefined;
  const hidden = { status: "hidden" } as const;
  const state = {
    checklist: hidden,
    copyRefused: false,
    figures: {
      data: {
        before: { cards: { salesCount: 2 }, daily: [] },
        month: {
          cards: { salesCount: 3 },
          daily: [],
          generatedAt: "2026-10-23T15:00:00.000Z",
          quality: { itemLinesWithUnknownCost: 0, salesCount: 3 },
          topProducts: [],
        },
        today: "2026-10-23",
      },
      status: "ready",
    },
    goals: hidden,
    rhythm: hidden,
    sessionRefused: false,
    stock: hidden,
  } as unknown as HomeState;
  return {
    ...original,
    useHome: () => ({
      online: true,
      reads: { goals: false, inventory: false, report: true },
      reload: nothing,
      reloading: false,
      retryFigures: nothing,
      retryGoals: nothing,
      retryRhythm: nothing,
      serverNow: () => Date.UTC(2026, 9, 23, 15),
      state,
    }),
  };
});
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
vi.mock("./home-kpi-cards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-kpi-cards")>()),
  KpiCards: ({
    month,
  }: {
    month: { error?: React.ReactNode; kind: string };
  }) =>
    month.kind === "error" ? (
      month.error
    ) : (
      <p>{month.kind === "period" ? "Cartões do período" : "Cartões"}</p>
    ),
}));
vi.mock("./home-chart", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-chart")>()),
  ChartBlock: () => <p>Gráfico</p>,
}));
vi.mock("./home-figures", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-figures")>()),
  TopProductsBlock: () => <p>Mais vendidos</p>,
}));
vi.mock("./home-period-row", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-period-row")>()),
  HomePeriodPicker: ({
    onPreset,
  }: {
    onPreset: (preset: PeriodPreset) => void;
  }) => {
    const pickYear = () => onPreset("year");
    return (
      <button onClick={pickYear} type="button">
        Escolher este ano
      </button>
    );
  },
}));

const { HomePage } = await import("./home-page");

const NOW = new Date("2026-10-23T15:00:00.000Z");
const UPDATE_FAILED =
  "Não foi possível atualizar. O que está na tela pode estar desatualizado.";
const ONLY_ONLINE = "Este período só abre com conexão.";
const RETRY = "Tentar novamente";

interface Asked {
  from: string;
  to: string;
}

const summaryOf = ({ from, to }: Asked) => ({
  cards: {
    items: 3,
    marginPercent: null,
    netSales: "130.00",
    operatingResult: "0.00",
    salesCount: 3,
    ticket: "43.33",
  },
  chain: {
    anticipationFees: "0.00",
    cogs: "0.00",
    commercialSurcharges: "0.00",
    contributionMargin: "0.00",
    discounts: "0.00",
    estimatedOperatingResult: "0.00",
    grossProfit: "0.00",
    grossSales: "130.00",
    linkedExpenses: "0.00",
    netSales: "130.00",
    operatingExpenses: "0.00",
    processingFees: "0.00",
    returns: "0.00",
  },
  generatedAt: NOW.toISOString(),
  period: { from, to },
  quality: {
    anticipationFeesUnknown: 0,
    itemLines: 3,
    itemLinesWithUnknownCost: 0,
    level: "complete",
    linkedExpenses: 0,
    missing: [],
    operatingExpenses: 0,
    processingFeesUnknown: 0,
    salesCount: 3,
  },
  topProducts: [],
});

const serve = () =>
  mocks.periodSummary.mockImplementation((asked: Asked) =>
    Promise.resolve(summaryOf(asked))
  );
const lose = () =>
  mocks.periodSummary.mockImplementation(() =>
    Promise.reject(
      Object.assign(new Error("sem resposta"), { name: "NoWorkerAnswerError" })
    )
  );

const said = () => document.body.textContent ?? "";
const line = () =>
  document.querySelector("[data-home-period] p")?.textContent ?? null;
const yearShown = () => screen.findByText("Cartões do período");
const refreshButton = () =>
  screen.getAllByRole("button", { name: "Atualizar" })[0] as HTMLElement;

function chooseYear() {
  render(<HomePage />);
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Escolher este ano" }));
  });
}

function refresh() {
  const before = mocks.periodSummary.mock.calls.length;
  act(() => {
    fireEvent.click(refreshButton());
  });
  expect(mocks.periodSummary.mock.calls.length).toBeGreaterThan(before);
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.localStorage.clear();
  serve();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Início com período escolhido: Atualizar que falha", () => {
  it("com os números na tela, a linha do seletor diz que não atualizou e oferece tentar de novo", async () => {
    chooseYear();
    await yearShown();
    lose();

    refresh();

    await waitFor(() => expect(line()).toContain(UPDATE_FAILED));
    expect(line()).toContain(RETRY);
    expect(said()).not.toContain(ONLY_ONLINE);
    expect(screen.getByText("Cartões do período")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: RETRY })).toHaveLength(1);
  });

  it("a leitura seguinte que dá certo tira a frase", async () => {
    chooseYear();
    await yearShown();
    lose();
    refresh();
    await waitFor(() => expect(line()).toContain(UPDATE_FAILED));
    let answer: () => void = () => undefined;
    mocks.periodSummary.mockImplementation(
      (asked: Asked) =>
        new Promise((resolve) => {
          answer = () => resolve(summaryOf(asked));
        })
    );

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: RETRY }));
    });
    // the sentence leaves as soon as the read starts: only the answer proves it does not come back
    await act(() => Promise.resolve(answer()));

    expect(said()).not.toContain(UPDATE_FAILED);
    expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
    expect(screen.getByText("Cartões do período")).toBeTruthy();
  });

  it("sem números do período, a frase de tela sem números continua", async () => {
    lose();

    chooseYear();

    await waitFor(() => expect(said()).toContain(ONLY_ONLINE));
    expect(said()).not.toContain(UPDATE_FAILED);
  });
});
