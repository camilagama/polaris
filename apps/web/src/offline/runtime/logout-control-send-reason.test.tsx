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
import { SUPPORT_EMAIL } from "../../lib/support-contact";
import { CLOSED_STORES_KEY } from "../../organization/closed-stores-memory";
import { MemoryOutboxStorage } from "../outbox/memory-storage";
import { Outbox } from "../outbox/outbox";
import { FakeCatalogServer, FakeWriter } from "../test-support";
import { LogoutControl } from "./logout-control";
import { OfflineRuntime, type RuntimeApi } from "./offline-runtime";

const mocks = vi.hoisted(() => ({
  online: true,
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
    fetch: () => Promise.resolve({ ok: true }),
    isOnline: () => mocks.online,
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
const OTHER = {
  id: B,
  name: "Empório do Porto",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const CLOSED_SHORT =
  "Esta loja foi encerrada: o que ficou neste aparelho não será enviado sozinho.";
const CLOSED_SEE = `${CLOSED_SHORT} Antes de descartar, veja a loja encerrada.`;
const PLAN =
  "Usar sem conexão faz parte do plano Pro, por isso o envio está parado.";
const PLAN_MANAGER = `${PLAN} Se você acabou de assinar, recarregue a página.`;
const PLAN_OTHERS = `${PLAN} Escreva para o suporte: ${SUPPORT_EMAIL}.`;
const OTHER_STORE = "Daqui não dá para enviar o que é desta loja.";
const NOT_STARTED =
  "Não foi possível enviar agora. Recarregue a página e tente novamente.";
const NO_CONNECTION =
  "Não foi possível enviar: sem conexão com o Polaris. Conecte-se e tente novamente.";
const RETRY = "Tentar enviar novamente";
const ATTENTION = "Ver Pendências";
const SEE_STORE = "Ver a loja encerrada";
const SEE_PLAN = "Ver Assinatura";

const rpcError = (code: string, reason?: string) =>
  Object.assign(new Error(code), {
    code,
    data: reason ? { reason } : undefined,
  });
const planRefusal = () => rpcError("FORBIDDEN", "entitlement_denied");
const closedRefusal = () => rpcError("FORBIDDEN", "organization_closed");

function leaseFor(organizationId: string) {
  return signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create"],
      deviceId: DEVICE,
      epoch: 0,
      expiresAt: new Date(NOW.getTime() + 24 * 3_600_000),
      grantId: "0199c2d0-0000-7000-8000-000000000900",
      issuedAt: new Date(NOW.getTime() - 3_600_000),
      organizationId,
      userId: USER,
    }),
    { id: "k1", secret: "s".repeat(40) }
  );
}

/** A browser with the real runtime over it: what is kept survives a new page (`make`). */
function browser() {
  const kept = new Map<string, string>();
  const outboxes = new Map<string, Outbox>();
  const server = new FakeCatalogServer();
  const state: { leaseError: Error | null; pushError: Error | null } = {
    leaseError: null,
    pushError: null,
  };
  const api: RuntimeApi = {
    deviceIsMine: () => Promise.resolve(true),
    issueLease: async (_deviceId, organizationId) => {
      if (state.leaseError) {
        throw state.leaseError;
      }
      return {
        expiresAt: new Date(NOW.getTime() + 24 * 3_600_000).toISOString(),
        lease: await leaseFor(organizationId),
      };
    },
    push: () => () =>
      Promise.reject(state.pushError ?? new TypeError("Failed to fetch")),
    registerDevice: () => Promise.resolve(DEVICE),
    sessionUserId: () => Promise.resolve(USER),
    signedInSession: () =>
      Promise.resolve({ sessionId: "sessao-a", userId: USER }),
    source: () => server,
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
      isOnline: () => mocks.online,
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
      now: () => NOW,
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
  const commandIdOf = (organizationId: string) =>
    `${organizationId.slice(0, -2)}${organizationId.slice(-1)}1`;
  /** One sale in the queue of this store, the runtime's page visiting it. */
  const queueIn = async (runtime: OfflineRuntime, organizationId: string) => {
    await runtime.start(organizationId);
    await outboxOf(organizationId).enqueue({
      baseVersion: null,
      commandId: commandIdOf(organizationId),
      deviceId: DEVICE,
      lease: await leaseFor(organizationId),
      organizationId,
      payload: { items: [], occurredAt: NOW.toISOString() },
      type: "sale.confirm",
    });
  };
  const refuse = async (organizationId: string) => {
    const commandId = commandIdOf(organizationId);
    await outboxOf(organizationId).markSending(commandId);
    await outboxOf(organizationId).reject(commandId, "insufficient_stock");
  };
  /** The queue of the screen's store is on disk and its lease is gone: the next page asks the server again. */
  const queuedWithoutLease = async () => {
    const first = make();
    await queueIn(first, A);
    await first.stop();
    for (const name of [...kept.keys()]) {
      if (name.startsWith("polaris.offline.lease")) {
        kept.delete(name);
      }
    }
  };
  return { make, outboxOf, queuedWithoutLease, queueIn, refuse, state };
}

type Browser = ReturnType<typeof browser>;

/** Queues one sale in each store given, then leaves the screen's store open. */
async function openOnScreenStore(queued: readonly string[], w = browser()) {
  const runtime = w.make();
  for (const organizationId of queued) {
    // biome-ignore lint/performance/noAwaitInLoops: the person visits one store at a time
    await w.queueIn(runtime, organizationId);
  }
  await runtime.start(A);
  mocks.runtime = runtime;
  return { runtime, w };
}

/** A new page whose lease request for the screen's store fails with `error`. */
async function screenStoreRefused(error: Error, w: Browser = browser()) {
  await w.queuedWithoutLease();
  w.state.leaseError = error;
  const runtime = w.make();
  await runtime.start(A);
  mocks.runtime = runtime;
  return { runtime, w };
}

const rememberStores = (key: string, stores: readonly unknown[]) =>
  window.localStorage.setItem(key, JSON.stringify(stores));

async function signOut(store: CurrentStore | null = SCREEN_STORE) {
  render(
    <CurrentStoreContext.Provider value={store}>
      <LogoutControl />
    </CurrentStoreContext.Provider>
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Sair" }));
  await screen.findByRole("alertdialog", { name: "Trabalho não enviado" });
}

const rows = () =>
  screen.getAllByRole("listitem").map((row) => row.textContent);
const description = () => {
  const id = screen.getByRole("alertdialog").getAttribute("aria-describedby");
  return document.getElementById(id ?? "")?.textContent;
};
const button = (name: string) => screen.queryByRole("button", { name });
const link = (name: string) => screen.queryByRole("link", { name });

const LOSES_ONE =
  "Este aparelho guarda 1 alteração que o Polaris ainda não recebeu. Se você sair agora, ela se perde.";

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  mocks.online = true;
  mocks.runtime = null;
  window.history.replaceState(null, "", "/");
  window.localStorage.clear();
  rememberStores(ORGANIZATIONS_CACHE_KEY, [OTHER]);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Sair com a loja da tela encerrada", () => {
  it("com conexão, diz que foi encerrada e leva à loja, sem envio nem Pendências", async () => {
    const { runtime, w } = await openOnScreenStore([A]);
    await w.refuse(A);
    await runtime.dropClosedCopy(A);

    await signOut();

    expect(rows()).toEqual([
      `Mercearia da Ana: 1 alteração. ${CLOSED_SEE}${SEE_STORE}`,
    ]);
    expect(link(SEE_STORE)?.getAttribute("href")).toBe(
      `/loja-encerrada?loja=${A}`
    );
    expect(button(RETRY)).toBeNull();
    expect(button(ATTENTION)).toBeNull();
    expect(description()).toBe(LOSES_ONE);
  });

  it("descoberta pelo envio do próprio Sair, diz o mesmo", async () => {
    const { w } = await openOnScreenStore([A]);
    w.state.pushError = closedRefusal();

    await signOut();

    expect(rows()).toEqual([
      `Mercearia da Ana: 1 alteração. ${CLOSED_SEE}${SEE_STORE}`,
    ]);
    expect(button(RETRY)).toBeNull();
  });

  it("sabida já na abertura da página, diz o mesmo", async () => {
    await screenStoreRefused(closedRefusal());

    await signOut();

    expect(rows()).toEqual([
      `Mercearia da Ana: 1 alteração. ${CLOSED_SEE}${SEE_STORE}`,
    ]);
  });

  it("já na tela da loja encerrada, a frase fica sem o convite e sem link", async () => {
    const w = browser();
    const first = w.make();
    await w.queueIn(first, A);
    await first.stop();
    // the panel of the closed store stands outside the store: a runtime that never started and no store on screen
    mocks.runtime = w.make();
    // the panel reads the closure from the server but not the list of active stores, which may still name this one
    rememberStores(ORGANIZATIONS_CACHE_KEY, [
      { ...OTHER, id: A, name: SCREEN_STORE.name },
      OTHER,
    ]);
    rememberStores(CLOSED_STORES_KEY, [{ id: A, name: SCREEN_STORE.name }]);
    window.history.replaceState(null, "", `/loja-encerrada?loja=${A}`);

    await signOut(null);

    expect(rows()).toEqual([`Mercearia da Ana: 1 alteração. ${CLOSED_SHORT}`]);
    expect(link(SEE_STORE)).toBeNull();
    expect(button(RETRY)).toBeNull();
    expect(description()).toBe(LOSES_ONE);
  });
});

describe("Sair com outra loja encerrada", () => {
  it("lembrada pelo aparelho, usa a frase da encerrada e leva a ela", async () => {
    await openOnScreenStore([B]);
    rememberStores(ORGANIZATIONS_CACHE_KEY, []);
    rememberStores(CLOSED_STORES_KEY, [{ id: B, name: OTHER.name }]);

    await signOut();

    expect(rows()).toEqual([
      `Empório do Porto (outra loja): 1 alteração. ${CLOSED_SEE}${SEE_STORE}`,
    ]);
    expect(link(SEE_STORE)?.getAttribute("href")).toBe(
      `/loja-encerrada?loja=${B}`
    );
    expect(button(RETRY)).toBeNull();
  });

  it("recusada nesta página, vale mesmo sem estar lembrada", async () => {
    const { runtime } = await openOnScreenStore([B]);
    await runtime.dropClosedCopy(B);

    await signOut();

    expect(rows()).toEqual([
      `Empório do Porto (outra loja): 1 alteração. ${CLOSED_SEE}${SEE_STORE}`,
    ]);
  });

  it("lembrada como encerrada mas de volta à lista das ativas, segue como outra loja", async () => {
    await openOnScreenStore([B]);
    rememberStores(CLOSED_STORES_KEY, [{ id: B, name: OTHER.name }]);

    await signOut();

    expect(rows()).toEqual([
      `Empório do Porto (outra loja): 1 alteração. ${OTHER_STORE}`,
    ]);
    expect(link(SEE_STORE)).toBeNull();
  });

  it("sem conexão, a frase fica sem o convite e sem link", async () => {
    await openOnScreenStore([B]);
    rememberStores(ORGANIZATIONS_CACHE_KEY, []);
    rememberStores(CLOSED_STORES_KEY, [{ id: B, name: OTHER.name }]);
    mocks.online = false;

    await signOut();

    expect(rows()).toEqual([
      `Empório do Porto (outra loja): 1 alteração. ${CLOSED_SHORT}`,
    ]);
    expect(link(SEE_STORE)).toBeNull();
    expect(button(RETRY)).toBeNull();
    expect(description()).toBe(LOSES_ONE);
  });

  it("junto de uma que pode enviar, o envio continua por causa da segunda", async () => {
    await openOnScreenStore([B, A]);
    rememberStores(ORGANIZATIONS_CACHE_KEY, []);
    rememberStores(CLOSED_STORES_KEY, [{ id: B, name: OTHER.name }]);
    mocks.online = false;

    await signOut();

    expect(rows()).toEqual([
      `Mercearia da Ana: 1 alteração. ${NO_CONNECTION}`,
      `Empório do Porto (outra loja): 1 alteração. ${CLOSED_SHORT}`,
    ]);
    expect(button(RETRY)).not.toBeNull();
    expect(description()).toContain("Se você sair agora sem enviar,");
  });
});

describe("Sair com o envio parado pelo plano", () => {
  it("para quem cuida da assinatura, oferece Ver Assinatura e não o envio", async () => {
    const { w } = await screenStoreRefused(planRefusal());
    await w.refuse(A);

    await signOut();

    expect(rows()).toEqual([
      `Mercearia da Ana: 1 alteração. ${PLAN_MANAGER}${SEE_PLAN}`,
    ]);
    expect(link(SEE_PLAN)?.getAttribute("href")).toBe(
      "/configuracoes?aba=assinatura"
    );
    expect(button(RETRY)).toBeNull();
    expect(button(ATTENTION)).toBeNull();
    expect(description()).toBe(LOSES_ONE);
  });

  it.each([
    ["sem a capability da assinatura", { role: "seller" }],
    ["com a assinatura desligada", { billingSelfService: false }],
  ])("%s, manda escrever ao suporte, sem link", async (_case, change) => {
    await screenStoreRefused(planRefusal());

    await signOut({ ...SCREEN_STORE, ...change });

    expect(rows()).toEqual([`Mercearia da Ana: 1 alteração. ${PLAN_OTHERS}`]);
    expect(link(SEE_PLAN)).toBeNull();
    expect(button(RETRY)).toBeNull();
  });
});

describe("Sair quando o envio não começa por outro motivo", () => {
  it("mantém a frase de recarregar, o envio e Ver Pendências", async () => {
    const { runtime, w } = await screenStoreRefused(
      rpcError("INTERNAL_SERVER_ERROR")
    );
    await w.refuse(A);
    await waitFor(() =>
      expect(runtime.getSnapshot().phase).toBe("unavailable")
    );

    await signOut();

    expect(rows()).toEqual([`Mercearia da Ana: 1 alteração. ${NOT_STARTED}`]);
    expect(button(RETRY)).not.toBeNull();
    expect(button(ATTENTION)).not.toBeNull();
    expect(description()).toContain("Se você sair agora sem enviar,");
  });
});
