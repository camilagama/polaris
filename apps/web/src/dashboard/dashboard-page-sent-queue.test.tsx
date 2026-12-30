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
import { sentFromQueueVersion } from "../lib/sent-from-queue";
import { OfflineRuntimeProvider } from "../offline/runtime/runtime-provider";
import { SentFromQueueWatch } from "../offline/runtime/sent-from-queue-watch";
import {
  connection,
  held,
  NOW,
  ORG_A,
  offlineFromTheStart,
  periodSummaryOf,
  queueOf,
  resetDevice,
  send,
  saleCommand,
  server,
  stockEntryCommand,
} from "../offline/runtime/sent-queue-test-support";
import { DashboardPage } from "./dashboard-page";

const periodSummary = vi.hoisted(() => vi.fn());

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
    report: {
      dailySales: () => new Promise(() => undefined),
      periodSummary: (input: unknown) => periodSummary(input),
    },
  },
}));
vi.mock("../lib/current-organization", () => {
  const organization = {
    id: "0199c2d0-0000-7000-8000-00000000a001",
    role: "owner",
    timezone: "America/Sao_Paulo",
  };
  const load = { current: organization, status: "ready" };
  const reload = () => undefined;
  return {
    useCurrentOrganization: () => ({
      organization,
      organizationId: organization.id,
    }),
    useOrganizationLoad: () => ({ load, reload }),
  };
});
vi.mock("./use-goals", () => ({
  useGoals: () => ({
    reload: () => undefined,
    state: { error: null, goals: [], isLoading: true },
  }),
}));

// drawing the whole screen on a busy machine takes longer than the 1 s and 5 s defaults
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 30_000 });

const METAS_TAB = /Metas/;
const FIGURES = "Como chegamos a este resultado";
// the device keeps a copy of the month, so today's notice of a failed read is the copy's
const FAILED = "Vendas feitas depois não estão aqui.";

const screenText = () =>
  (document.body.textContent ?? "").replaceAll("\u00A0", " ");

const shows = (money: string) =>
  waitFor(() => expect(screenText()).toContain(money));

const monthReads = () =>
  periodSummary.mock.calls.filter(([input]) => input.from === "2026-10-01")
    .length;

const settled = () =>
  act(() => new Promise<void>((done) => setTimeout(done, 20)));

function app(page: boolean) {
  return (
    <OfflineRuntimeProvider>
      <SentFromQueueWatch />
      {page ? <DashboardPage /> : <p>Outra tela</p>}
    </OfflineRuntimeProvider>
  );
}

function open(page = true) {
  const view = render(app(page));
  return { goToResult: () => view.rerender(app(true)) };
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
  periodSummary
    .mockReset()
    .mockImplementation((input: { from: string; to: string }) =>
      Promise.resolve(periodSummaryOf(input))
    );
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/?screen=dashboard&periodo=este-mes");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o Resultado depois que a venda guardada é enviada", () => {
  it("aberto quando a conexão volta, com a leitura antes da venda: mostra a venda sem toque", async () => {
    await keepSale(ORG_A);
    offlineFromTheStart();
    open();
    await settled();

    await connection(true);
    await screen.findByText(FIGURES);
    expect(screenText()).not.toContain("R$ 10,00");
    const reads = monthReads();

    await send();

    await shows("R$ 10,00");
    await settled();
    expect(monthReads()).toBe(reads + 1);
  });

  it("aberto durante o envio, mostra a venda quando ele termina", async () => {
    await keepSale();
    open(false);
    await settled();
    const answer = held<void>();
    const sending = send(() => "accepted", answer.promise);
    cleanup();
    open();
    await screen.findByText(FIGURES);
    expect(monthReads()).toBe(1);

    answer.resolve();
    await act(() => sending);

    await shows("R$ 10,00");
    expect(monthReads()).toBe(2);
  });

  it("venda aceita com outra tela aberta: o Resultado aberto depois já a mostra, numa leitura só", async () => {
    await keepSale();
    const view = open(false);
    await settled();

    const told = sentFromQueueVersion();
    await send();
    // the notice of the send leaves after an import(): a screen opened before it reads twice
    await waitFor(() => expect(sentFromQueueVersion()).toBeGreaterThan(told));
    view.goToResult();

    await shows("R$ 10,00");
    await settled();
    expect(monthReads()).toBe(1);
  });

  it("venda aceita com as Metas na frente: voltar ao Resumo a mostra", async () => {
    await keepSale();
    open();
    await screen.findByText(FIGURES);
    fireEvent.click(screen.getByRole("tab", { name: METAS_TAB }));

    await send();
    await settled();
    expect(monthReads()).toBe(1);
    fireEvent.click(screen.getByRole("tab", { name: "Resumo" }));

    await shows("R$ 10,00");
    expect(monthReads()).toBe(2);
  });

  it("várias vendas na mesma rodada, uma releitura", async () => {
    await keepSale();
    await keepSale();
    await keepSale();
    open();
    await screen.findByText(FIGURES);

    await send();

    await shows("R$ 30,00");
    await settled();
    expect(monthReads()).toBe(2);
  });

  it("os números ficam na tela durante a releitura, e a falha mostra o aviso de hoje", async () => {
    server.saleDays = ["2026-10-02"];
    await keepSale();
    open();
    await screen.findByText(FIGURES);
    await shows("R$ 10,00");
    const reading = held<never>();
    periodSummary.mockReturnValue(reading.promise);

    await send();

    await waitFor(() => expect(monthReads()).toBe(2));
    expect(screen.getByText(FIGURES)).toBeTruthy();
    expect(screenText()).toContain("R$ 10,00");

    await act(async () => {
      reading.reject(
        Object.assign(new Error("INTERNAL_SERVER_ERROR"), {
          code: "INTERNAL_SERVER_ERROR",
          status: 500,
        })
      );
      await reading.promise.catch(() => undefined);
    });

    await shows(FAILED);
    expect(screenText()).toContain("R$ 10,00");
  });

  it("venda recusada e movimento de estoque enviado não releem o Resultado", async () => {
    await keepStockEntry();
    await keepSale();
    open();
    await screen.findByText(FIGURES);

    await send((id) => (id.endsWith("1") ? "accepted" : "rejected"));
    await send(() => "rejected");
    await settled();

    expect(server.stockReceived).toBe(1);
    expect(monthReads()).toBe(1);
  });
});
