// @vitest-environment happy-dom
import {
  act,
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFirstSteps } from "../app-shell/first-steps";
import { clearPeriodSummaryCaches } from "../lib/period-summary-cache";
import { OfflineRuntimeProvider } from "../offline/runtime/runtime-provider";
import { SentFromQueueWatch } from "../offline/runtime/sent-from-queue-watch";
import {
  connection,
  deviceChanged,
  deviceCopy,
  discard,
  held,
  NOW,
  ORG_A,
  ORG_B,
  offlineFromTheStart,
  periodSummaryOf,
  productCommand,
  queueOf,
  resetDevice,
  resubmit,
  retry,
  send,
  saleCommand,
  server,
  stockEntryCommand,
  uuid,
} from "../offline/runtime/sent-queue-test-support";
import { forgetLargeCatalog } from "./home-inventory";
import { HomePage } from "./home-page";

const NOTICE =
  "Não foi possível atualizar. O que está na tela pode estar desatualizado.";

const shop = vi.hoisted(() => ({ id: "" }));
const calls = vi.hoisted(() => ({
  balances: vi.fn(),
  periodSummary: vi.fn(),
}));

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
    inventory: { listBalances: (input: unknown) => calls.balances(input) },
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
  const organization = () => ({
    id: shop.id,
    role: "owner",
    timezone: "America/Sao_Paulo",
  });
  return {
    useCurrentOrganization: () => ({
      organization: organization(),
      organizationId: shop.id,
      organizations: [{ id: shop.id }],
    }),
    useOrganizationLoad: () => ({
      load: { current: organization(), status: "ready" },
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
  HomePeriodPicker: () => null,
}));

// the whole page mounts here: on a busy machine the first answer takes more than the default second
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const numbers = (month: number, before = 0) => `Mês ${month}, antes ${before}`;
const shown = (month: number, before = 0) =>
  waitFor(() => expect(screen.getByText(numbers(month, before))).toBeTruthy());

const readsFrom = (from: string) =>
  calls.periodSummary.mock.calls.filter(([input]) => input.from === from)
    .length;
const monthReads = () => readsFrom("2026-10-01");
const beforeReads = () => calls.periodSummary.mock.calls.length - monthReads();

const settled = () =>
  act(() => new Promise<void>((done) => setTimeout(done, 20)));

function app(page: boolean) {
  return (
    <OfflineRuntimeProvider>
      <SentFromQueueWatch />
      {page ? <HomePage /> : <p>Outra tela</p>}
    </OfflineRuntimeProvider>
  );
}

function open(page = true) {
  const view = render(app(page));
  return {
    goHome: () => view.rerender(app(true)),
    leaveHome: () => view.rerender(app(false)),
    rerender: () => view.rerender(app(page)),
  };
}

/** Variants under the limit of 3 until the stock entry kept here is recorded. */
function balances() {
  const variant = (quantity: number) => ({
    movingAverageCost: "1.00",
    productId: uuid(200),
    productStatus: "active",
    quantity,
  });
  return Promise.resolve({
    entries:
      server.stockReceived > 0
        ? [variant(9), variant(9)]
        : [variant(1), variant(2)],
    nextCursor: null,
  });
}

async function keepSale(organizationId = ORG_A, occurredAt?: string) {
  const command = await saleCommand(organizationId, occurredAt);
  await queueOf(organizationId).enqueue(command);
  return command.commandId;
}

async function keepStockEntry() {
  await queueOf(ORG_A).enqueue(await stockEntryCommand());
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  resetDevice();
  shop.id = ORG_A;
  calls.periodSummary
    .mockReset()
    .mockImplementation((input: { from: string; to: string }) =>
      Promise.resolve(periodSummaryOf(input))
    );
  calls.balances.mockReset().mockImplementation(balances);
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

describe("o Início depois que a venda guardada é enviada", () => {
  it("a conexão volta, os números são lidos antes de o servidor gravar e passam a contar a venda sem toque", async () => {
    await keepSale();
    offlineFromTheStart();
    open();
    await settled();
    expect(calls.periodSummary).not.toHaveBeenCalled();

    await connection(true);
    await shown(0);
    expect(monthReads()).toBe(1);

    await send();

    await shown(1);
    await settled();
    expect(monthReads()).toBe(2);
  });

  it("aberto durante o envio, conta a venda quando ele termina", async () => {
    await keepSale();
    const answer = held<void>();
    open(false);
    await settled();
    const sending = send(() => "accepted", answer.promise);
    cleanup();
    open();
    await shown(0);

    answer.resolve();
    await act(() => sending);

    await shown(1);
    await settled();
    expect(monthReads()).toBe(2);
  });

  it("5 vendas na mesma rodada de envio: uma releitura só, com todas", async () => {
    for (let n = 0; n < 5; n += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: queued in order
      await keepSale();
    }
    open();
    await shown(0);

    await send();

    await shown(5);
    await settled();
    expect(monthReads()).toBe(2);
  });

  it("venda de data anterior: relê a janela anterior no servidor, sem a cópia do dia", async () => {
    await keepSale(ORG_A, "2026-09-10T12:00:00.000Z");
    open();
    await shown(0);
    expect(beforeReads()).toBe(1);

    await send();

    await shown(0, 1);
    expect(beforeReads()).toBe(2);
  });

  it("venda de data anterior aceita com outra tela aberta: o Início aberto depois não usa a cópia do dia", async () => {
    await keepSale(ORG_A, "2026-09-10T12:00:00.000Z");
    const view = open();
    await shown(0);
    view.leaveHome();

    await send();
    await settled();
    view.goHome();

    await shown(0, 1);
  });

  it("venda das 23h do último dia do mês, no fuso da loja, é da janela anterior", async () => {
    await keepSale(ORG_A, "2026-10-01T02:00:00.000Z");
    const view = open();
    await shown(0);
    view.leaveHome();

    await send();
    await settled();
    view.goHome();

    await shown(0, 1);
  });

  it("produto cadastrado sem conexão com estoque inicial atualiza o bloco de estoque", async () => {
    await queueOf(ORG_A).enqueue(await productCommand({ quantity: 9 }));
    open();
    await waitFor(() =>
      expect(screen.getByText("2 variantes com saldo baixo")).toBeTruthy()
    );

    await send();

    await waitFor(() =>
      expect(screen.queryByText("2 variantes com saldo baixo")).toBeNull()
    );
    expect(calls.balances).toHaveBeenCalledTimes(2);
  });

  it("produto sem estoque inicial não relê", async () => {
    await queueOf(ORG_A).enqueue(await productCommand(null));
    open();
    await shown(0);

    await send();
    await settled();

    expect(monthReads()).toBe(1);
  });

  it("venda recusada, tentada de novo e aceita passa a contar", async () => {
    const commandId = await keepSale();
    open();
    await shown(0);
    await send(() => "rejected");

    await retry(commandId);
    await send();

    await shown(1);
    await settled();
    expect(monthReads()).toBe(2);
  });

  it("movimento de estoque guardado e enviado atualiza o bloco de estoque", async () => {
    await keepStockEntry();
    open();
    await waitFor(() =>
      expect(screen.getByText("2 variantes com saldo baixo")).toBeTruthy()
    );

    await send();

    await waitFor(() =>
      expect(screen.queryByText("2 variantes com saldo baixo")).toBeNull()
    );
    expect(calls.balances).toHaveBeenCalledTimes(2);
  });

  it("venda recusada reenviada por Pendências e aceita passa a contar", async () => {
    const commandId = await keepSale();
    open();
    await shown(0);
    await send(() => "rejected");

    await resubmit(commandId);
    await send();

    await shown(1);
    await settled();
    expect(monthReads()).toBe(2);
  });

  it("os números ficam na tela durante a releitura, e a falha mostra o aviso de hoje", async () => {
    server.saleDays = ["2026-10-02"];
    await keepSale();
    open();
    await shown(1);
    const reading = held<never>();
    calls.periodSummary.mockReturnValue(reading.promise);

    await send();

    await waitFor(() => expect(monthReads()).toBe(2));
    expect(screen.getByText(numbers(1))).toBeTruthy();

    await act(async () => {
      reading.reject(
        Object.assign(new Error("INTERNAL_SERVER_ERROR"), {
          code: "INTERNAL_SERVER_ERROR",
          status: 500,
        })
      );
      await reading.promise.catch(() => undefined);
    });

    await waitFor(() => expect(screen.getByText(NOTICE)).toBeTruthy());
    expect(screen.getByText(numbers(1))).toBeTruthy();
  });
});

describe("o que não é envio aceito não relê o Início", () => {
  it("sem venda na fila, mudanças no aparelho não leem de novo", async () => {
    open();
    await shown(0);

    await deviceChanged();
    await deviceChanged();
    await settled();

    expect(monthReads()).toBe(1);
  });

  it("venda recusada não relê, nem depois de outro envio, nem ao ser descartada", async () => {
    const commandId = await keepSale();
    open();
    await shown(0);

    await send(() => "rejected");
    await send(() => "rejected");
    await deviceChanged();
    await settled();
    expect(monthReads()).toBe(1);

    await discard(commandId);
    await settled();
    expect(monthReads()).toBe(1);
  });

  it("trocar de loja com venda na fila não lê a outra duas vezes", async () => {
    await keepSale(ORG_A);
    await keepSale(ORG_B);
    const view = open();
    await shown(0);
    calls.periodSummary.mockClear();

    shop.id = ORG_B;
    view.rerender();
    await shown(0);
    await deviceChanged();
    await settled();

    expect(monthReads()).toBe(1);
  });

  it("perder a cópia do aparelho e voltar a tê-la não lê de novo", async () => {
    await keepSale();
    open();
    await shown(0);

    await deviceCopy(true);
    await deviceCopy(false);
    await deviceChanged();
    await settled();

    expect(monthReads()).toBe(1);
  });
});
