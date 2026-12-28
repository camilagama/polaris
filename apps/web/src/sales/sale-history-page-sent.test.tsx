// @vitest-environment happy-dom
import type {
  PushCommandReadModel,
  SaleListEntryReadModel,
} from "@polaris/contracts";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HISTORY_PERIOD_STATE } from "../dashboard/result-period";
import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  LIST_REFRESH_FAILED_TEXT,
  LIST_REFRESHING_TEXT,
} from "../lib/list-refresh-text";
import { signOfflineLease } from "../lib/offline-lease-token";
import { MemoryOutboxStorage } from "../offline/outbox/memory-storage";
import { Outbox } from "../offline/outbox/outbox";
import type { LocalWorkspace } from "../offline/runtime/use-local-workspace";
import { type PushFunction, syncOutbox } from "../offline/sync-runner";
import { SaleHistoryPage } from "./sale-history-page";

const list = vi.fn();
const periodSummary = vi.fn();
const device = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const workspaces = new Map<string, unknown>();
  return {
    clear: () => workspaces.clear(),
    read: (organizationId: string) => workspaces.get(organizationId) ?? null,
    set: (organizationId: string, workspace: unknown) => {
      workspaces.set(organizationId, workspace);
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    report: { periodSummary: (input: unknown) => periodSummary(input) },
    sale: { list: (input: unknown) => list(input) },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../offline/runtime/use-local-workspace", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useLocalWorkspace: (organizationId: string) =>
      useSyncExternalStore(device.subscribe, () => device.read(organizationId)),
  };
});

// the whole page mounts here: on a busy machine the first answer takes more than the default second
configure({ asyncUtilTimeout: 5000 });
vi.setConfig({ testTimeout: 30_000 });

const NOW = new Date("2026-06-20T15:00:00Z");
const DEVICE_ID = "0199c2d0-0000-7000-8000-0000000000d1";
const PERIOD = { from: "2026-06-01", to: "2026-06-15" };

const organization = (letter: "a" | "b") => ({
  id: `0199c2d0-0000-7000-8000-00000000a00${letter === "a" ? 1 : 2}`,
  name: `Loja ${letter}`,
  role: "owner",
  timezone: "America/Sao_Paulo",
});
const STORE_A = organization("a");
const STORE_B = organization("b");

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

const official = (n: number): SaleListEntryReadModel => ({
  cancelledAt: null,
  confirmedAt: "2026-06-10T12:00:01.000Z",
  customerId: uuid(7000 + n),
  customerName: `Cliente ${n}`,
  hasReturns: false,
  id: uuid(5000 + n),
  itemCount: 1,
  occurredAt: "2026-06-10T12:00:00.000Z",
  occurredOn: "2026-06-10",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
});

/** An answer the test gives when it wants to. */
function held<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: Error) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

/** The sales the server has: what `sale.list` and the period total answer from. */
let server: SaleListEntryReadModel[] = [];

/** The queue of one store on the device, with its own lease, and a send that the server accepts or refuses. */
async function deviceQueue(store: typeof STORE_A, sales: number) {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create"],
      deviceId: DEVICE_ID,
      epoch: 0,
      expiresAt: new Date(NOW.getTime() + 72 * 3_600_000),
      grantId: uuid(900),
      issuedAt: NOW,
      organizationId: store.id,
      userId: "user-1",
    }),
    { id: "k1", secret: "s".repeat(40) }
  );
  const outbox = new Outbox({
    deviceId: DEVICE_ID,
    now: () => NOW,
    organizationId: store.id,
    storage: new MemoryOutboxStorage(),
    userId: "user-1",
  });
  for (let n = 1; n <= sales; n += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: queued in order
    await outbox.enqueue({
      baseVersion: null,
      commandId: uuid(n),
      deviceId: DEVICE_ID,
      lease,
      organizationId: store.id,
      payload: {
        items: [{ quantity: 1, unitPrice: "10.00", variantId: uuid(100) }],
        occurredAt: "2026-06-10T12:00:00.000Z",
      },
      type: "sale.confirm",
    });
  }

  let online = true;
  let dataVersion = 1;
  const publish = () => {
    device.set(store.id, {
      dataVersion,
      online,
      runtime: {},
      stores: { outbox, writer: { recentSalesRows: async () => [] } },
    } as unknown as LocalWorkspace);
  };
  /** The server records the sales it accepts BEFORE answering, as the real one does. */
  const push =
    (
      verdict: (commandId: string) => "accepted" | "rejected",
      gate: Promise<void> = Promise.resolve()
    ): PushFunction =>
    async ({ commands }: { commands: PushCommandReadModel[] }) => {
      await gate;
      return {
        results: commands.map((command) => {
          const status = verdict(command.commandId);
          if (status === "accepted") {
            server = [official(server.length + 1), ...server];
          }
          return {
            code: status === "accepted" ? null : "insufficient_stock",
            commandId: command.commandId,
            replayed: false,
            result: null,
            status,
          };
        }),
      };
    };

  return {
    async changed() {
      await act(async () => {
        dataVersion += 1;
        publish();
        // the queue read the change provoked is issued before this one and so answers first
        await outbox.snapshot();
      });
    },
    async connection(next: boolean) {
      await act(async () => {
        online = next;
        publish();
        await outbox.snapshot();
      });
    },
    offlineFromTheStart() {
      online = false;
      publish();
    },
    publish,
    /** The send of the runtime: the queue goes out, then the screens are told once to read again. */
    async send(
      verdict: (commandId: string) => "accepted" | "rejected" = () =>
        "accepted",
      gate?: Promise<void>
    ) {
      await syncOutbox({ outbox, push: push(verdict, gate) });
      await this.changed();
    },
  };
}

function open(store = STORE_A, period: typeof PERIOD | null = null) {
  window.history.replaceState(
    period === null ? null : { [HISTORY_PERIOD_STATE]: period },
    "",
    "/sales/history"
  );
  const page = (current: typeof STORE_A) => (
    <StaticOrganizationProvider organization={current}>
      <SaleHistoryPage />
    </StaticOrganizationProvider>
  );
  const view = render(page(store));
  return { switchTo: (next: typeof STORE_A) => view.rerender(page(next)) };
}

const screenText = () =>
  (document.body.textContent ?? "").replaceAll("\u00A0", " ");

const keptRows = () =>
  within(
    screen.getByRole("region", { name: "Guardadas neste aparelho" })
  ).queryAllByRole("listitem");

const kept = (count: number) =>
  waitFor(() => expect(keptRows()).toHaveLength(count));

const listedSales = () => document.querySelectorAll("[data-sale-id]");

const cardGone = () =>
  waitFor(() =>
    expect(
      screen.queryByRole("region", { name: "Guardadas neste aparelho" })
    ).toBeNull()
  );

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  sessionStorage.clear();
  device.clear();
  server = [];
  list
    .mockReset()
    .mockImplementation(() =>
      Promise.resolve({ hasMore: false, sales: server })
    );
  periodSummary.mockReset().mockImplementation(() =>
    Promise.resolve({
      cards: {
        netSales: `${server.length * 10}.00`,
        salesCount: server.length,
      },
    })
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o Histórico depois que a venda guardada é enviada", () => {
  it("a conexão volta, a lista é lida antes de o servidor gravar e a venda aparece na lista e no total sem toque", async () => {
    const queue = await deviceQueue(STORE_A, 1);
    queue.offlineFromTheStart();
    open(STORE_A, PERIOD);
    await kept(1);
    await queue.connection(true);
    await waitFor(() => expect(screenText()).toContain("R$ 0,00"));
    expect(list).toHaveBeenCalledTimes(1);

    await queue.send();

    await cardGone();
    await waitFor(() => expect(listedSales()).toHaveLength(1));
    await waitFor(() => expect(screenText()).toContain("R$ 10,00"));
    expect(list).toHaveBeenCalledTimes(2);
    expect(periodSummary).toHaveBeenCalledTimes(2);
  });

  it("aberto durante o envio, mostra a venda quando ele termina", async () => {
    const queue = await deviceQueue(STORE_A, 1);
    queue.publish();
    const answer = held<void>();
    const sending = queue.send(() => "accepted", answer.promise);
    open();
    await kept(1);
    await waitFor(() => expect(screenText()).toContain("Nenhuma venda ainda."));

    answer.resolve();
    await act(() => sending);

    await cardGone();
    await waitFor(() => expect(listedSales()).toHaveLength(1));
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("5 vendas na fila saem num envio só: uma releitura da lista e uma do total, com todas", async () => {
    const queue = await deviceQueue(STORE_A, 5);
    queue.publish();
    open(STORE_A, PERIOD);
    await kept(5);
    await waitFor(() => expect(screenText()).toContain("R$ 0,00"));

    await queue.send();

    await waitFor(() => expect(listedSales()).toHaveLength(5));
    await waitFor(() => expect(screenText()).toContain("R$ 50,00"));
    expect(list).toHaveBeenCalledTimes(2);
    expect(periodSummary).toHaveBeenCalledTimes(2);
  });

  it("a aceita antes de uma recusada é relida uma vez; a recusada fica no cartão sem repetir a leitura", async () => {
    const queue = await deviceQueue(STORE_A, 2);
    queue.publish();
    open();
    await kept(2);

    await queue.send((id) => (id === uuid(1) ? "accepted" : "rejected"));
    await waitFor(() => expect(listedSales()).toHaveLength(1));
    await queue.send(() => "rejected");
    await queue.changed();

    await kept(1);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("durante a releitura as linhas e os filtros ficam, e a falha mostra o aviso de sempre", async () => {
    server = [official(1)];
    const queue = await deviceQueue(STORE_A, 1);
    queue.publish();
    open(STORE_A, PERIOD);
    await kept(1);
    await waitFor(() => expect(listedSales()).toHaveLength(1));
    const reading = held<never>();
    list.mockReturnValueOnce(reading.promise);

    await queue.send();

    await waitFor(() => expect(screenText()).toContain(LIST_REFRESHING_TEXT));
    expect(listedSales()).toHaveLength(1);
    expect(list.mock.calls[1]).toEqual(list.mock.calls[0]);

    await act(async () => {
      reading.reject(new Error("rede"));
      await reading.promise.catch(() => undefined);
    });

    await screen.findByText(LIST_REFRESH_FAILED_TEXT);
    expect(listedSales()).toHaveLength(1);
  });
});

describe("o foco na releitura depois do envio", () => {
  const rowLink = async (n: number) =>
    (await screen.findByText(`Cliente ${n}`)).closest("a") as HTMLAnchorElement;

  /** Two pages read, then a send with the focus on the row of the customer `n`: 1 is on the first page, 9 past it. */
  async function sendWithFocusOn(n: 1 | 9) {
    server = [official(1)];
    list.mockImplementation((input: { offset?: number }) =>
      Promise.resolve(
        input.offset
          ? { hasMore: false, sales: [official(9)] }
          : { hasMore: true, sales: server }
      )
    );
    const queue = await deviceQueue(STORE_A, 1);
    queue.publish();
    open();
    await kept(1);
    const more = await screen.findByRole("button", { name: "Carregar mais" });
    act(() => more.focus());
    fireEvent.click(more);
    const older = await rowLink(9);
    await waitFor(() => expect(document.activeElement).toBe(older));
    const focused = await rowLink(n);
    act(() => focused.focus());

    await queue.send();

    await waitFor(() => expect(screen.queryByText("Cliente 9")).toBeNull());
    return focused;
  }

  it("a linha que continua na 1ª página guarda o foco", async () => {
    const focused = await sendWithFocusOn(1);

    expect(document.activeElement).toBe(focused);
  });

  it("a linha além da 1ª página sai e o foco vai ao título", async () => {
    await sendWithFocusOn(9);

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { name: "Histórico de vendas" })
      )
    );
  });
});

describe("o que não é envio não relê o Histórico", () => {
  it("sem venda guardada, mudanças no aparelho não leem de novo", async () => {
    const queue = await deviceQueue(STORE_A, 0);
    queue.publish();
    open();
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));

    await queue.changed();
    await queue.changed();

    expect(list).toHaveBeenCalledTimes(1);
  });

  it("trocar de loja com vendas guardadas não lê a lista da outra duas vezes", async () => {
    const first = await deviceQueue(STORE_A, 2);
    const second = await deviceQueue(STORE_B, 1);
    first.publish();
    second.publish();
    const page = open();
    await kept(2);
    list.mockClear();

    page.switchTo(STORE_B);
    await kept(1);
    await second.changed();

    expect(list).toHaveBeenCalledTimes(1);
  });

  it("perder a cópia do aparelho e voltar a tê-la não lê a lista de novo", async () => {
    const queue = await deviceQueue(STORE_A, 2);
    queue.publish();
    open();
    await kept(2);

    act(() => device.set(STORE_A.id, null));
    await cardGone();
    await queue.changed();
    await kept(2);

    expect(list).toHaveBeenCalledTimes(1);
  });

  it("cair e voltar a conexão só lê a lista uma vez a mais, a da própria volta", async () => {
    const queue = await deviceQueue(STORE_A, 2);
    queue.publish();
    open();
    await kept(2);

    await queue.connection(false);
    await queue.changed();
    expect(list).toHaveBeenCalledTimes(1);
    await queue.connection(true);
    await queue.changed();

    await kept(2);
    expect(list).toHaveBeenCalledTimes(2);
  });
});
