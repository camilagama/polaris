// @vitest-environment happy-dom
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ORGANIZATIONS_CACHE_KEY } from "../../lib/current-organization-model";
import {
  type CurrentStore,
  CurrentStoreContext,
} from "../../lib/current-store-context";
import { signOfflineLease } from "../../lib/offline-lease-token";
import { MemoryOutboxStorage } from "../outbox/memory-storage";
import { Outbox } from "../outbox/outbox";
import { FakeCatalogServer, FakeWriter } from "../test-support";
import { LogoutControl } from "./logout-control";
import { OfflineRuntime, type RuntimeApi } from "./offline-runtime";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  runtime: null as unknown,
}));

vi.mock("./runtime-context", () => ({
  useOfflineRuntime: () => mocks.runtime,
}));
vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    device: {
      revokeCurrent: () => Promise.resolve({ endedCurrentSession: false }),
    },
  },
}));
vi.mock("../../lib/browser-connection", () => ({
  browserConnection: {
    fetch: mocks.fetch,
    isOnline: () => true,
    subscribe: () => () => undefined,
  },
}));

const NOW = new Date("2026-12-29T15:00:00.000Z");
const USER = "usuario-a";
const DEVICE = "0199c2d0-0000-7000-8000-0000000000d1";
const A = "0199c2d0-0000-7000-8000-00000000000a";
const B = "0199c2d0-0000-7000-8000-00000000000b";
const SCREEN_STORE: CurrentStore = {
  billingSelfService: true,
  name: "Mercearia da Ana",
  organizationId: A,
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const OTHER_STORE = "Daqui não dá para enviar o que é desta loja.";
const NOT_STARTED =
  "Não foi possível enviar agora. Recarregue a página e tente novamente.";
const NO_CONNECTION =
  "Não foi possível enviar: sem conexão com o Polaris. Conecte-se e tente novamente.";
const RETRY = "Tentar enviar novamente";
const STAY = "Ficar conectado";
const ATTENTION = "Ver Pendências";

function leaseFor(organizationId: string, now: Date = NOW) {
  return signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create"],
      deviceId: DEVICE,
      epoch: 0,
      expiresAt: new Date(now.getTime() + 24 * 3_600_000),
      grantId: "0199c2d0-0000-7000-8000-000000000900",
      issuedAt: new Date(now.getTime() - 3_600_000),
      organizationId,
      userId: USER,
    }),
    { id: "k1", secret: "s".repeat(40) }
  );
}

interface BrowserState {
  /** The push is answered; otherwise it gets no answer. */
  answers: boolean;
  /** The lease request fails, so a start with none cached ends as unavailable. */
  leaseFails: boolean;
  online: boolean;
  /** The first download never ends: the start stays "starting" with the stores open. */
  stillDownloading: boolean;
  /** Time gone by since `NOW`, for the runtime and the leases it gets. */
  laterMs: number;
}

/** A browser with the real runtime over it: what is kept survives a new page (`make`). */
function browser() {
  const kept = new Map<string, string>();
  const outboxes = new Map<string, Outbox>();
  const server = new FakeCatalogServer();
  const state: BrowserState = {
    answers: false,
    laterMs: 0,
    leaseFails: false,
    online: true,
    stillDownloading: false,
  };
  const sent: string[] = [];
  const now = () => new Date(NOW.getTime() + state.laterMs);
  const api: RuntimeApi = {
    deviceIsMine: () => Promise.resolve(true),
    issueLease: async (_deviceId, organizationId) => {
      if (state.leaseFails) {
        throw Object.assign(new Error("boom"), {
          code: "INTERNAL_SERVER_ERROR",
        });
      }
      return {
        expiresAt: new Date(now().getTime() + 24 * 3_600_000).toISOString(),
        lease: await leaseFor(organizationId, now()),
      };
    },
    push:
      (organizationId) =>
      ({ commands }) => {
        if (!state.answers) {
          return Promise.reject(new TypeError("Failed to fetch"));
        }
        sent.push(...commands.map(() => organizationId));
        return Promise.resolve({
          results: commands.map((command) => ({
            code: null,
            commandId: command.commandId,
            replayed: false,
            result: null,
            status: "accepted" as const,
          })),
        });
      },
    registerDevice: () => Promise.resolve(DEVICE),
    sessionUserId: () => Promise.resolve(USER),
    signedInSession: () =>
      Promise.resolve({ sessionId: "sessao-a", userId: USER }),
    source: () =>
      state.stillDownloading
        ? {
            getCursor: () => new Promise<never>(() => undefined),
            page: () => new Promise<never>(() => undefined),
            pull: () => new Promise<never>(() => undefined),
            recentSales: () => new Promise<never>(() => undefined),
          }
        : server,
  };
  const outboxOf = (organizationId: string) => {
    const outbox =
      outboxes.get(organizationId) ??
      new Outbox({
        deviceId: DEVICE,
        now: () => NOW,
        organizationId,
        storage: new MemoryOutboxStorage(),
        userId: USER,
      });
    outboxes.set(organizationId, outbox);
    return outbox;
  };
  const make = () =>
    new OfflineRuntime({
      api,
      deviceLabel: null,
      isOnline: () => state.online,
      keyValues: {
        keys: () => [...kept.keys()],
        read: (name) => kept.get(name) ?? null,
        remove: (name) => {
          kept.delete(name);
        },
        write: (name, value) => {
          kept.set(name, value);
        },
      },
      namespaceFor: (userId, organizationId) =>
        Promise.resolve({
          coordinatorName: `c-${organizationId}`,
          databaseFile: `d-${organizationId}`,
          key: `${userId}-${organizationId}`,
          organizationId,
          userId,
        }),
      now,
      openDataChannel: () => ({
        close: () => undefined,
        post: () => undefined,
        subscribe: () => () => undefined,
      }),
      openStores: (namespace) =>
        Promise.resolve({
          close: () => Promise.resolve(),
          outbox: outboxOf(namespace.organizationId),
          writer: new FakeWriter(),
        }),
      outboxOnDisk: () => Promise.resolve(false),
      purge: () => Promise.resolve(),
      schedule: () => () => undefined,
      wipeCollections: () => Promise.resolve(),
    });
  const commandIdOf = (organizationId: string, n: number) =>
    `${organizationId.slice(0, -2)}${organizationId.slice(-1)}${n}`;
  const queue = async (organizationId: string, commands: number) => {
    const lease = await leaseFor(organizationId);
    for (let n = 1; n <= commands; n += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: commands are queued in order
      await outboxOf(organizationId).enqueue({
        baseVersion: null,
        commandId: commandIdOf(organizationId, n),
        deviceId: DEVICE,
        lease,
        organizationId,
        payload: { items: [], occurredAt: NOW.toISOString() },
        type: "sale.confirm",
      });
    }
  };
  const refuseFirst = async (organizationId: string) => {
    const commandId = commandIdOf(organizationId, 1);
    await outboxOf(organizationId).markSending(commandId);
    await outboxOf(organizationId).reject(commandId, "insufficient_stock");
  };
  return { kept, make, outboxOf, queue, refuseFirst, sent, state };
}

type Browser = ReturnType<typeof browser>;

/** Queues one command (or the number given) in each store, visiting it, and leaves the store of the screen open. */
async function openOnScreenStore(
  queued: readonly (readonly [string, number])[],
  w: Browser = browser()
) {
  const runtime = w.make();
  for (const [organizationId, commands] of queued) {
    // biome-ignore lint/performance/noAwaitInLoops: the person visits one store at a time
    await runtime.start(organizationId);
    await w.queue(organizationId, commands);
  }
  await runtime.start(A);
  mocks.runtime = runtime;
  return { runtime, w };
}

/** A new page whose start of the screen's store failed: the queue is on disk and nothing is open. */
async function screenStoreNeverOpened(w: Browser = browser()) {
  const first = w.make();
  await first.start(A);
  await w.queue(A, 1);
  await first.stop();
  // with a lease cached the start would open the store anyway
  for (const name of [...w.kept.keys()]) {
    if (name.startsWith("polaris.offline.lease")) {
      w.kept.delete(name);
    }
  }
  const runtime = w.make();
  w.state.leaseFails = true;
  await runtime.start(A);
  mocks.runtime = runtime;
  return { runtime, w };
}

async function signOut(store: CurrentStore | null = SCREEN_STORE) {
  const user = userEvent.setup();
  render(
    <CurrentStoreContext.Provider value={store}>
      <LogoutControl />
    </CurrentStoreContext.Provider>
  );
  await user.click(screen.getByRole("button", { name: "Sair" }));
  await screen.findByRole("alertdialog", { name: "Trabalho não enviado" });
  return user;
}

const rows = () =>
  screen.getAllByRole("listitem").map((row) => row.textContent);
const description = () => {
  const id = screen.getByRole("alertdialog").getAttribute("aria-describedby");
  return document.getElementById(id ?? "")?.textContent;
};
const button = (name: string) => screen.queryByRole("button", { name });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  mocks.fetch.mockReset();
  mocks.fetch.mockResolvedValue({ ok: true });
  mocks.runtime = null;
  window.localStorage.clear();
  window.localStorage.setItem(
    ORGANIZATIONS_CACHE_KEY,
    JSON.stringify([
      {
        id: B,
        name: "Empório do Porto",
        role: "owner",
        timezone: "America/Sao_Paulo",
      },
    ])
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Sair com trabalho de uma loja que não é a da tela", () => {
  it.each([
    ["com conexão", true],
    ["sem conexão", false],
  ])("%s, a linha diz que daqui não dá para enviar", async (_case, online) => {
    const { w } = await openOnScreenStore([[B, 2]]);
    w.state.online = online;

    await signOut();

    expect(rows()).toEqual([
      `Empório do Porto (outra loja): 2 alterações. ${OTHER_STORE}`,
    ]);
  });

  it("só com ela, não há envio a prometer e Ficar conectado é o principal", async () => {
    await openOnScreenStore([[B, 2]]);

    await signOut();

    expect(button(RETRY)).toBeNull();
    expect(button(STAY)?.classList).toContain("bg-primary");
    expect(description()).toBe(
      "Este aparelho guarda 2 alterações que o Polaris ainda não recebeu. Se você sair agora, elas se perdem."
    );
  });

  it("uma só alteração é dita no singular", async () => {
    await openOnScreenStore([[B, 1]]);

    await signOut();

    expect(description()).toBe(
      "Este aparelho guarda 1 alteração que o Polaris ainda não recebeu. Se você sair agora, ela se perde."
    );
  });

  it("sem loja na tela, nenhuma linha promete envio", async () => {
    const w = browser();
    const first = w.make();
    await first.start(B);
    await w.queue(B, 1);
    await first.stop();
    mocks.runtime = w.make();

    await signOut(null);

    expect(rows()).toEqual([`Empório do Porto: 1 alteração. ${OTHER_STORE}`]);
    expect(button(RETRY)).toBeNull();
  });

  it("no misto, o envio leva a fila da loja da tela e o foco fica na caixa do painel", async () => {
    const { w } = await openOnScreenStore([
      [B, 2],
      [A, 1],
    ]);
    const user = await signOut();
    expect(rows()).toEqual([
      `Mercearia da Ana: 1 alteração. ${NO_CONNECTION}`,
      `Empório do Porto (outra loja): 2 alterações. ${OTHER_STORE}`,
    ]);
    expect(button(STAY)?.classList).not.toContain("bg-primary");
    expect(description()).toContain("Se você sair agora sem enviar,");
    const box = screen.getByRole("alertdialog").parentElement;
    w.state.answers = true;

    await user.click(screen.getByRole("button", { name: RETRY }));

    await waitFor(() => expect(button(RETRY)).toBeNull());
    expect(rows()).toEqual([
      `Empório do Porto (outra loja): 2 alterações. ${OTHER_STORE}`,
    ]);
    expect(w.sent).toEqual([A]);
    expect((await w.outboxOf(B).snapshot()).commands).toHaveLength(2);
    expect(document.activeElement).toBe(box);
  });

  it("Ver Pendências não aparece quando só a outra loja tem item recusado", async () => {
    const { w } = await openOnScreenStore([
      [B, 1],
      [A, 1],
    ]);
    await w.refuseFirst(B);

    await signOut();

    expect(button(ATTENTION)).toBeNull();
  });

  it("Ver Pendências aparece quando a loja da tela tem item para decidir", async () => {
    const { w } = await openOnScreenStore([
      [B, 1],
      [A, 1],
    ]);
    await w.refuseFirst(A);

    await signOut();

    expect(button(ATTENTION)).not.toBeNull();
  });
});

describe("Sair quando o envio da loja da tela nem começa", () => {
  it("a abertura falhou: diz para recarregar, mantém o botão e Ver Pendências", async () => {
    const { runtime, w } = await screenStoreNeverOpened();
    expect(runtime.getSnapshot().phase).toBe("unavailable");
    await w.refuseFirst(A);

    await signOut();

    expect(rows()).toEqual([`Mercearia da Ana: 1 alteração. ${NOT_STARTED}`]);
    expect(button(RETRY)).not.toBeNull();
    expect(button(ATTENTION)).not.toBeNull();
    expect(description()).toContain("Se você sair agora sem enviar,");
  });

  it("a loja ainda está abrindo: diz para recarregar e não envia nada", async () => {
    const w = browser();
    const first = w.make();
    await first.start(A);
    await w.queue(A, 1);
    await first.stop();
    w.state.answers = true;
    w.state.stillDownloading = true;
    const runtime = w.make();
    runtime.start(A).catch(() => undefined);
    await waitFor(() => expect(runtime.logoutWorkspace()).not.toBeNull());
    expect(runtime.getSnapshot().phase).toBe("starting");
    mocks.runtime = runtime;

    await signOut();

    expect(rows()).toEqual([`Mercearia da Ana: 1 alteração. ${NOT_STARTED}`]);
    expect(button(RETRY)).not.toBeNull();
    expect(w.sent).toEqual([]);
  });

  it("com o acesso sem conexão vencido, o Sair ainda renova e envia a fila", async () => {
    const w = browser();
    const first = w.make();
    await first.start(A);
    await w.queue(A, 1);
    await first.stop();
    w.state.laterMs = 25 * 3_600_000;
    w.state.leaseFails = true;
    const runtime = w.make();
    await runtime.start(A);
    expect(runtime.getSnapshot().phase).toBe("expired");
    mocks.runtime = runtime;
    w.state.leaseFails = false;
    w.state.answers = true;
    const assign = vi
      .spyOn(window.location, "assign")
      .mockImplementation(() => undefined);

    render(
      <CurrentStoreContext.Provider value={SCREEN_STORE}>
        <LogoutControl />
      </CurrentStoreContext.Provider>
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "Sair" }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
    expect(w.sent).toEqual([A]);
  });

  it("sem conexão, fica o texto de sem conexão", async () => {
    const w = browser();
    const first = w.make();
    await first.start(A);
    await w.queue(A, 1);
    await first.stop();
    w.state.stillDownloading = true;
    const runtime = w.make();
    runtime.start(A).catch(() => undefined);
    await waitFor(() => expect(runtime.logoutWorkspace()).not.toBeNull());
    mocks.runtime = runtime;
    w.state.online = false;

    await signOut();

    expect(rows()).toEqual([`Mercearia da Ana: 1 alteração. ${NO_CONNECTION}`]);
  });
});
