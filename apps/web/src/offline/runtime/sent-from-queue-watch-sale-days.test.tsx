// @vitest-environment happy-dom
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFirstSteps } from "../../app-shell/first-steps";
import { forgetLargeCatalog } from "../../home/home-inventory";
import { HomePage } from "../../home/home-page";
import { clearPeriodSummaryCaches } from "../../lib/period-summary-cache";
import { sentFromQueueVersion } from "../../lib/sent-from-queue";
import { OfflineRuntimeProvider } from "./runtime-provider";
import { SentFromQueueWatch } from "./sent-from-queue-watch";
import {
  deviceChanged,
  NOW,
  ORG_A,
  periodSummaryOf,
  queueOf,
  resetDevice,
  saleCommand,
  send,
} from "./sent-queue-test-support";

const NOTICE =
  "Não foi possível atualizar. O que está na tela pode estar desatualizado.";
const EARLIER_MONTH = "2026-09-10T12:00:00.000Z";

const calls = vi.hoisted(() => ({ periodSummary: vi.fn() }));

vi.mock("../../lib/browser-connection", async () => {
  const support = await import("./sent-queue-test-support");
  return support.connectionModule;
});
vi.mock("./offline-runtime", async () => {
  const support = await import("./sent-queue-test-support");
  return support.runtimeModule;
});
vi.mock("./enabled", () => ({ OFFLINE_RUNTIME_ENABLED: true }));
vi.mock("./sync-leader", () => ({
  holdSyncLeadership: () => ({ isLeader: () => true, stop: () => undefined }),
}));
vi.mock("./sync-scheduler", () => ({
  startSyncScheduler: () => ({
    refresh: () => undefined,
    stop: () => undefined,
    syncNow: () => Promise.resolve(),
  }),
}));
vi.mock("../../pwa/runtime", () => ({ getUpdateStore: () => null }));
vi.mock("../../lib/orpc", () => ({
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
vi.mock("../../lib/current-organization", () => {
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
vi.mock("../../home/closed-store-line", () => ({
  ClosedStoreLine: () => null,
  ReopenedNotice: () => null,
}));
vi.mock("../../home/home-kpi-cards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../home/home-kpi-cards")>()),
  KpiCards: ({
    figures,
  }: {
    figures: {
      before: { cards: { salesCount: number } };
      month: { cards: { salesCount: number } };
    };
  }) => (
    <p>
      Mês {figures.month.cards.salesCount}, antes{" "}
      {figures.before.cards.salesCount}
    </p>
  ),
}));
vi.mock("../../home/home-chart", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../home/home-chart")>()),
  ChartBlock: () => null,
}));
vi.mock("../../home/home-figures", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../home/home-figures")>()),
  TopProductsBlock: () => null,
}));
vi.mock("../../home/home-goal", () => ({
  GoalBlock: () => null,
  OfflineGoalBlock: () => null,
}));
vi.mock("../../home/home-rhythm", () => ({ RhythmBlock: () => null }));
vi.mock("../../home/home-period-row", () => ({
  HomePeriodNotes: () => null,
  HomePeriodPicker: () => null,
}));

// the whole page mounts here: on a busy machine the first answer takes more than the default second
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const shown = (month: number, before: number) =>
  waitFor(() =>
    expect(screen.getByText(`Mês ${month}, antes ${before}`)).toBeTruthy()
  );

const beforeReads = () =>
  calls.periodSummary.mock.calls.filter(([input]) => input.from < "2026-10-01")
    .length;

function app(page: boolean) {
  return (
    <OfflineRuntimeProvider>
      <SentFromQueueWatch />
      {page ? <HomePage /> : <p>Outra tela</p>}
    </OfflineRuntimeProvider>
  );
}

function open() {
  const view = render(app(true));
  return {
    goHome: () => view.rerender(app(true)),
    leaveHome: () => view.rerender(app(false)),
  };
}

async function keepSale(occurredAt?: string) {
  const command = await saleCommand(ORG_A, occurredAt);
  await queueOf(ORG_A).enqueue(command);
  return command.commandId;
}

/** Sends the queue and waits until the screens were told. */
async function sendAndTell() {
  const told = sentFromQueueVersion();
  await send();
  await waitFor(() => expect(sentFromQueueVersion()).toBeGreaterThan(told));
}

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

describe("o dia que vale para a cópia da janela anterior do Início", () => {
  it("vendas de mais de um dia na mesma leva: vale a mais antiga, mesmo guardada depois", async () => {
    await keepSale();
    await keepSale(EARLIER_MONTH);
    const view = open();
    await shown(0, 0);
    expect(beforeReads()).toBe(1);
    view.leaveHome();

    await sendAndTell();
    view.goHome();

    await shown(1, 1);
    expect(beforeReads()).toBe(2);
  });

  it("venda recusada de data anterior, descartada na mesma leva de um envio, não conta", async () => {
    const refused = await keepSale(EARLIER_MONTH);
    const view = open();
    await shown(0, 0);
    await send(() => "rejected");
    await keepSale();
    await deviceChanged();
    view.leaveHome();

    // discarded without the screens being told: it leaves in the same look at the queue as the sale sent
    await queueOf(ORG_A).discard(refused);
    await sendAndTell();
    calls.periodSummary.mockImplementation(
      (input: { from: string; to: string }) =>
        input.from < "2026-10-01"
          ? Promise.reject(new Error("sem resposta"))
          : Promise.resolve(periodSummaryOf(input))
    );
    view.goHome();

    await shown(1, 0);
    expect(beforeReads()).toBe(1);
    expect(screen.queryByText(NOTICE)).toBeNull();
  });
});
