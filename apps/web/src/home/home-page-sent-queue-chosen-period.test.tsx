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
import { clearFirstSteps } from "../app-shell/first-steps";
import type { PeriodPreset } from "../dashboard/result-period";
import { clearPeriodSummaryCaches } from "../lib/period-summary-cache";
import { OfflineRuntimeProvider } from "../offline/runtime/runtime-provider";
import { SentFromQueueWatch } from "../offline/runtime/sent-from-queue-watch";
import {
  NOW,
  ORG_A,
  periodSummaryOf,
  queueOf,
  resetDevice,
  saleCommand,
  send,
} from "../offline/runtime/sent-queue-test-support";
import { forgetLargeCatalog } from "./home-inventory";
import { HomePage } from "./home-page";

const calls = vi.hoisted(() => ({ periodSummary: vi.fn() }));

vi.mock("../lib/browser-connection", async () => {
  const support = await import("../offline/runtime/sent-queue-test-support");
  return support.connectionModule;
});
vi.mock("../offline/runtime/offline-runtime", async () => {
  const support = await import("../offline/runtime/sent-queue-test-support");
  return support.runtimeModule;
});
vi.mock("../offline/runtime/enabled", () => ({
  OFFLINE_RUNTIME_ENABLED: true,
}));
vi.mock("../offline/runtime/sync-leader", () => ({
  holdSyncLeadership: () => ({ isLeader: () => true, stop: () => undefined }),
}));
vi.mock("../offline/runtime/sync-scheduler", () => ({
  startSyncScheduler: () => ({
    refresh: () => undefined,
    stop: () => undefined,
    syncNow: () => Promise.resolve(),
  }),
}));
vi.mock("../pwa/runtime", () => ({ getUpdateStore: () => null }));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: { list: () => Promise.resolve({ goals: [] }) },
    inventory: {
      listBalances: () =>
        Promise.resolve({ entries: [], more: false, nextCursor: null }),
    },
    report: {
      dailySales: () => Promise.reject(new Error("sem série")),
      periodSummary: (input: unknown) => calls.periodSummary(input),
    },
    sale: {
      list: () => Promise.resolve({ hasMore: false, sales: [{}] }),
    },
    stockSettings: { get: () => Promise.resolve({ lowStockThreshold: 3 }) },
  },
}));
vi.mock("../lib/current-organization", () => {
  const reload = () => undefined;
  const organization = {
    id: "0199c2d0-0000-7000-8000-00000000a001",
    role: "owner",
    timezone: "America/Sao_Paulo",
  };
  return {
    useCurrentOrganization: () => ({
      organization,
      organizationId: organization.id,
      organizations: [{ id: organization.id }],
    }),
    useOrganizationLoad: () => ({
      load: { current: organization, status: "ready" },
      reload,
    }),
  };
});
vi.mock("./closed-store-line", () => ({
  ClosedStoreLine: () => null,
  ReopenedNotice: () => null,
}));
vi.mock("./home-kpi-cards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-kpi-cards")>()),
  KpiCards: ({
    month,
  }: {
    month:
      | { kind: "period"; source: { summary: { cards: Cards } } }
      | { kind: "figures" | "loading" | "error" };
  }) => (
    <p>
      {month.kind === "period"
        ? `Período ${month.source.summary.cards.salesCount}`
        : month.kind}
    </p>
  ),
}));
vi.mock("./home-chart", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-chart")>()),
  ChartBlock: () => null,
}));
vi.mock("./home-figures", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-figures")>()),
  TopProductsBlock: () => null,
}));
vi.mock("./home-goal", () => ({
  GoalBlock: () => null,
  OfflineGoalBlock: () => null,
}));
vi.mock("./home-rhythm", () => ({ RhythmBlock: () => null }));
vi.mock("./home-period-row", () => ({
  HomePeriodNotes: () => null,
  HomePeriodPicker: ({
    onPreset,
  }: {
    onPreset: (preset: PeriodPreset) => void;
  }) => {
    const pickLastMonth = () => onPreset("last-month");
    return (
      <button onClick={pickLastMonth} type="button">
        Mês passado
      </button>
    );
  },
}));

interface Cards {
  salesCount: number;
}

// the whole page mounts here: on a busy machine the first answer takes more than the default second
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const LAST_MONTH = { from: "2026-09-01", to: "2026-09-30" };

/** Reads of the chosen period: the page's own read of the days before the month asks for no ranking. */
const chosenReads = () =>
  calls.periodSummary.mock.calls.filter(
    ([input]) => input.from === LAST_MONTH.from && input.topProducts
  ).length;

const settled = () =>
  act(() => new Promise<void>((done) => setTimeout(done, 20)));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  resetDevice();
  calls.periodSummary
    .mockReset()
    .mockImplementation((input: { from: string; to: string }) =>
      Promise.resolve(periodSummaryOf(input))
    );
  window.history.replaceState(null, "", "/");
  forgetLargeCatalog();
  window.sessionStorage.clear();
  window.localStorage.clear();
  clearPeriodSummaryCaches(window.localStorage);
  clearFirstSteps();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o Início com período escolhido depois que a venda guardada é enviada", () => {
  it("relê o período e passa a contar a venda, sem toque", async () => {
    await queueOf(ORG_A).enqueue(
      await saleCommand(ORG_A, "2026-09-10T12:00:00.000Z")
    );
    render(
      <OfflineRuntimeProvider>
        <SentFromQueueWatch />
        <HomePage />
      </OfflineRuntimeProvider>
    );
    fireEvent.click(await screen.findByRole("button", { name: "Mês passado" }));
    await waitFor(() => expect(screen.getByText("Período 0")).toBeTruthy());
    expect(chosenReads()).toBe(1);

    await send();

    await waitFor(() => expect(screen.getByText("Período 1")).toBeTruthy());
    await settled();
    expect(chosenReads()).toBe(2);
  });
});
