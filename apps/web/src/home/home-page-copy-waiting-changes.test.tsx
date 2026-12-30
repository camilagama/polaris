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
import { useCallback } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearFirstSteps } from "../app-shell/first-steps";
import { clearPeriodSummaryCaches } from "../lib/period-summary-cache";
import { OfflineRuntimeProvider } from "../offline/runtime/runtime-provider";
import { SentFromQueueWatch } from "../offline/runtime/sent-from-queue-watch";
import {
  connection,
  countQueue,
  deviceChanged,
  held,
  NOW,
  ORG_A,
  offlineFromTheStart,
  periodSummaryOf,
  queueOf,
  resetDevice,
  saleCommand,
  send,
} from "../offline/runtime/sent-queue-test-support";
import { forgetLargeCatalog } from "./home-inventory";
import { HomePage } from "./home-page";

const ONE =
  "Há 1 alteração guardada neste aparelho que ainda não entra nestes números.";
const TWO =
  "Há 2 alterações guardadas neste aparelho que ainda não entram nestes números.";
const ANY = /neste aparelho que ainda não entram? nestes números/;
const STALE_TITLE = "Não deu para atualizar";
const CONFIRMED = /^Confirmado em/;
const SHOWN_COPY = "Mostrando os números de";
const NO_CONNECTION = /^Sem conexão\. Os números/;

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
    figures,
  }: {
    figures: { month: { cards: { salesCount: number } } };
  }) => <p>Mês {figures.month.cards.salesCount}</p>,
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
  HomePeriodPicker({ onPreset }: { onPreset: (preset: "last-month") => void }) {
    const pick = useCallback(() => onPreset("last-month"), [onPreset]);
    return (
      <button onClick={pick} type="button">
        Mês passado
      </button>
    );
  },
}));

configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const settled = () =>
  act(() => new Promise<void>((done) => setTimeout(done, 20)));

const cards = (count = 0) => screen.getByText(`Mês ${count}`);
const shown = (count = 0) => waitFor(() => expect(cards(count)).toBeTruthy());

function open() {
  render(
    <OfflineRuntimeProvider>
      <SentFromQueueWatch />
      <HomePage />
    </OfflineRuntimeProvider>
  );
}

async function keepSales(count: number) {
  for (let n = 0; n < count; n += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: queued in order
    await queueOf(ORG_A).enqueue(await saleCommand());
  }
}

/** A visit with a connection, which leaves the copy of the figures on the device. */
async function visitWithConnection() {
  open();
  await shown();
  await settled();
  cleanup();
}

/** A visit that is left open, without a connection. */
async function visitOffline() {
  open();
  await screen.findByText(CONFIRMED);
}

function serverError() {
  return Object.assign(new Error("INTERNAL_SERVER_ERROR"), {
    code: "INTERNAL_SERVER_ERROR",
    status: 500,
  });
}

/** The next reads of the figures fail, in a way trying again may help. */
function readsFail() {
  calls.periodSummary.mockImplementation(() => Promise.reject(serverError()));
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

describe.each([
  { sales: 1, text: ONE },
  { sales: 2, text: TWO },
])(
  "o Início com os números do aparelho e $sales na fila",
  ({ sales, text }) => {
    it("sem conexão: texto de apoio logo acima dos cartões, sem levar o foco", async () => {
      await keepSales(sales);
      open();
      await countQueue();
      await shown();
      expect(screen.queryByText(ANY)).toBeNull();
      const online = cards();

      await connection(false);

      const note = screen.getByText(text);
      expect(note.getAttribute("role")).toBe("status");
      expect(note.classList.contains("text-support")).toBe(true);
      expect(note.nextElementSibling?.contains(cards())).toBe(true);
      expect(document.activeElement).toBe(document.body);
      // the sales kept are never added to the numbers, and the cards are not mounted again by the line
      expect(cards()).toBe(online);
    });

    it("aberto já sem conexão, com a cópia de uma visita anterior", async () => {
      await visitWithConnection();
      await keepSales(sales);
      offlineFromTheStart();
      open();
      await countQueue();

      expect(await screen.findByText(text)).toBeTruthy();
      expect(screen.getByText(CONFIRMED)).toBeTruthy();
      expect(cards()).toBeTruthy();
    });

    it("com conexão e a leitura falhando: dentro do aviso de cópia", async () => {
      await visitWithConnection();
      await keepSales(sales);
      readsFail();
      open();
      await countQueue();

      const note = await screen.findByText(text);
      const notice = screen.getByText(STALE_TITLE).closest('[role="status"]');
      expect(notice?.contains(note)).toBe(true);
      expect(screen.getAllByText(ANY)).toHaveLength(1);
      expect(cards()).toBeTruthy();
    });
  }
);

describe("a frase acompanha a fila", () => {
  it("a contagem muda no mesmo parágrafo; um redesenho não o troca", async () => {
    await visitWithConnection();
    await keepSales(1);
    offlineFromTheStart();
    open();
    await countQueue();
    const note = await screen.findByText(ONE);

    await deviceChanged();
    expect(screen.getByText(ONE)).toBe(note);

    await keepSales(1);
    await countQueue();
    expect(screen.getByText(TWO)).toBe(note);
  });

  it("a conexão volta, a fila é enviada com a cópia ainda na tela e a frase sai", async () => {
    await visitWithConnection();
    await keepSales(1);
    offlineFromTheStart();
    open();
    await countQueue();
    await screen.findByText(ONE);
    const reading = held<void>();
    calls.periodSummary.mockImplementation(
      async (input: { from: string; to: string }) => {
        await reading.promise;
        return periodSummaryOf(input);
      }
    );

    await connection(true);
    // still the device's numbers
    expect(screen.getByText(ONE)).toBeTruthy();

    await send();
    await countQueue();
    expect(screen.queryByText(ANY)).toBeNull();
    // the sale is already on the server and the numbers on the screen are still the copy's
    expect(cards()).toBeTruthy();

    await act(async () => reading.resolve());
    await shown(1);
    expect(screen.queryByText(ANY)).toBeNull();
  });

  it("com a leitura ainda falhando, a fila enviada tira a frase do aviso", async () => {
    await visitWithConnection();
    await keepSales(1);
    readsFail();
    open();
    await countQueue();
    await screen.findByText(ONE);

    await send();
    await countQueue();

    await waitFor(() => expect(screen.getByText(STALE_TITLE)).toBeTruthy());
    expect(screen.queryByText(ANY)).toBeNull();
  });
});

describe("a contagem é a do Resultado e do selo do topo", () => {
  it("a venda recusada não entra na conta", async () => {
    await visitWithConnection();
    await keepSales(1);
    await send(() => "rejected");
    await keepSales(1);
    offlineFromTheStart();
    open();
    await countQueue();

    expect(await screen.findByText(ONE)).toBeTruthy();
  });

  it("a venda que está sendo enviada ainda conta", async () => {
    await visitWithConnection();
    await keepSales(2);
    const answer = held<void>();
    const sending = send(() => "accepted", answer.promise);
    offlineFromTheStart();
    await visitOffline();
    await countQueue();
    const { pending, sending: going } = await queueOf(ORG_A).snapshot();
    expect({ pending, going }).toEqual({ pending: 0, going: 2 });

    expect(screen.getByText(TWO)).toBeTruthy();

    await act(async () => answer.resolve());
    await act(() => sending);
  });
});

describe("o período escolhido que vem da própria cópia", () => {
  /** "Mês passado" is read once, which keeps its copy, and then stops answering. */
  async function lastMonthFails() {
    open();
    await shown();
    fireEvent.click(screen.getByText("Mês passado"));
    await waitFor(() =>
      expect(calls.periodSummary).toHaveBeenCalledWith(
        expect.objectContaining({ from: "2026-09-01", topProducts: 5 })
      )
    );
    await settled();
    cleanup();
    calls.periodSummary.mockImplementation(
      (input: { from: string; to: string; topProducts?: number }) =>
        input.from === "2026-09-01"
          ? Promise.reject(serverError())
          : Promise.resolve(periodSummaryOf(input))
    );
  }

  it("com conexão e a leitura dele falhando, a frase vai junto do aviso ao lado do seletor, e sai com o envio", async () => {
    await lastMonthFails();
    await keepSales(1);
    open();
    await countQueue();
    await shown();
    expect(screen.queryByText(ANY)).toBeNull();

    fireEvent.click(screen.getByText("Mês passado"));

    const note = await screen.findByText(ONE);
    expect(note.getAttribute("role")).toBe("status");
    expect(note.previousElementSibling?.textContent).toContain(SHOWN_COPY);

    await send();
    await countQueue();
    expect(screen.queryByText(ANY)).toBeNull();
  });

  it("com a página inteira na cópia, a frase aparece uma vez só", async () => {
    await lastMonthFails();
    await keepSales(1);
    open();
    await countQueue();
    await shown();
    fireEvent.click(screen.getByText("Mês passado"));
    await screen.findByText(ONE);

    await connection(false);

    expect(screen.getAllByText(ANY)).toHaveLength(1);
  });
});

describe("quando a frase não aparece", () => {
  it("fila vazia, sem conexão e com a leitura falhando", async () => {
    await visitWithConnection();
    offlineFromTheStart();
    open();
    await countQueue();
    await screen.findByText(CONFIRMED);
    expect(screen.queryByText(ANY)).toBeNull();

    readsFail();
    await connection(true);
    cleanup();
    open();
    await countQueue();
    await screen.findByText(STALE_TITLE);
    expect(screen.queryByText(ANY)).toBeNull();
  });

  it("sem cópia e sem conexão: os cartões não têm número", async () => {
    await keepSales(1);
    offlineFromTheStart();
    open();
    await countQueue();

    await screen.findByText(NO_CONNECTION);
    expect(screen.queryByText(ANY)).toBeNull();
  });

  it("sem cópia e com a leitura falhando", async () => {
    await keepSales(1);
    readsFail();
    open();
    await countQueue();

    await screen.findByText("Não foi possível carregar os números da loja.");
    expect(screen.queryByText(ANY)).toBeNull();
  });

  it("números lidos agora do servidor, mesmo com a fila cheia", async () => {
    await keepSales(2);
    open();
    await countQueue();
    await shown();
    await settled();

    expect(screen.queryByText(ANY)).toBeNull();
  });
});
