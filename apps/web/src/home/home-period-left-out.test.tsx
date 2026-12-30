// @vitest-environment happy-dom
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useCallback } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFirstSteps } from "../app-shell/first-steps";
import type { PeriodPreset } from "../dashboard/result-period";
import { clearPeriodSummaryCaches } from "../lib/period-summary-cache";
import { REFRESH_FAILED_TEXT } from "../lib/refresh-failed-text";
import { OfflineRuntimeProvider } from "../offline/runtime/runtime-provider";
import { SentFromQueueWatch } from "../offline/runtime/sent-from-queue-watch";
import {
  connection,
  countQueue,
  NOW,
  ORG_A,
  periodSummaryOf,
  queueOf,
  resetDevice,
  saleCommand,
} from "../offline/runtime/sent-queue-test-support";
import { forgetLargeCatalog } from "./home-inventory";
import { HomePage } from "./home-page";

const LEFT_OUT = /neste aparelho que ainda não entram? nestes números/;
const COPY_SHOWN = /Mostrando os números de/;
const LOAD_FAILED = "Não foi possível carregar o resultado.";
// "Este ano" keeps no copy on the device: only this month and the last one do
const YEAR_FROM = "2026-01-01";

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
      listBalances: () => Promise.resolve({ entries: [], nextCursor: null }),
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
  const organizations = [{ id: organization.id }];
  return {
    useCurrentOrganization: () => ({
      organization,
      organizationId: organization.id,
      organizations,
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
      | { error: React.ReactNode; kind: "error" }
      | { kind: "figures" | "loading" | "period" };
  }) => (month.kind === "error" ? month.error : <p>Cartões: {month.kind}</p>),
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
vi.mock("./home-period-row", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./home-period-row")>()),
  HomePeriodPicker({ onPreset }: { onPreset: (preset: PeriodPreset) => void }) {
    const pick = useCallback(() => onPreset("year"), [onPreset]);
    return (
      <button onClick={pick} type="button">
        Este ano
      </button>
    );
  },
}));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const settled = () =>
  act(() => new Promise<void>((done) => setTimeout(done, 20)));

/** A server failure with a reason of its own: a month's copy could stand in for it, and the read is not tried again. */
const serverError = () =>
  Object.assign(new Error("INTERNAL_SERVER_ERROR"), {
    code: "INTERNAL_SERVER_ERROR",
    data: { reason: "not_transient" },
    status: 500,
  });

const serve = () =>
  calls.periodSummary.mockImplementation(
    (input: { from: string; to: string }) =>
      Promise.resolve(periodSummaryOf(input))
  );
/** Only the reads of the chosen period fail: the page's own figures keep coming from the server. */
const failTheYear = () =>
  calls.periodSummary.mockImplementation(
    (input: { from: string; to: string }) =>
      input.from === YEAR_FROM
        ? Promise.reject(serverError())
        : Promise.resolve(periodSummaryOf(input))
  );

/** The Início with one sale waiting in the queue and the page's figures just read from the server. */
async function openWithASaleWaiting() {
  await queueOf(ORG_A).enqueue(await saleCommand());
  render(
    <OfflineRuntimeProvider>
      <SentFromQueueWatch />
      <HomePage />
    </OfflineRuntimeProvider>
  );
  await countQueue();
  await screen.findByText("Cartões: figures");
}

const chooseTheYear = () => fireEvent.click(screen.getByText("Este ano"));

/** The control of every "not shown": the same sale and the same matcher do find the sentence over the device's copy. */
async function sayItOverTheCopy() {
  await connection(false);
  expect(await screen.findByText(LEFT_OUT)).toBeTruthy();
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  resetDevice();
  calls.periodSummary.mockReset();
  serve();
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

describe("a frase das alterações guardadas no período escolhido", () => {
  it("período sem cópia própria que falha mostra só o erro, sem e com números na tela", async () => {
    await openWithASaleWaiting();
    failTheYear();

    chooseTheYear();

    expect(await screen.findByText(LOAD_FAILED)).toBeTruthy();
    expect(screen.queryByText(LEFT_OUT)).toBeNull();

    serve();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await screen.findByText("Cartões: period");
    await settled();

    failTheYear();
    fireEvent.click(
      screen.getAllByRole("button", { name: "Atualizar" })[0] as HTMLElement
    );

    expect(await screen.findByText(REFRESH_FAILED_TEXT)).toBeTruthy();
    expect(screen.getByText("Cartões: period")).toBeTruthy();
    expect(screen.queryByText(LEFT_OUT)).toBeNull();
    expect(screen.queryByText(COPY_SHOWN)).toBeNull();

    await sayItOverTheCopy();
  });

  it("período lido agora do servidor, com a venda na fila, não mostra a frase", async () => {
    await openWithASaleWaiting();

    chooseTheYear();
    await screen.findByText("Cartões: period");
    await settled();

    expect(screen.queryByText(LEFT_OUT)).toBeNull();
    expect(screen.queryByText(COPY_SHOWN)).toBeNull();
    expect(calls.periodSummary).toHaveBeenCalledWith(
      expect.objectContaining({ from: YEAR_FROM, topProducts: 5 })
    );

    await sayItOverTheCopy();
  });
});
