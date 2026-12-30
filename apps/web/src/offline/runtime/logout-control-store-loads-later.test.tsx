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
const CLOSED_SEE =
  "Esta loja foi encerrada: o que ficou neste aparelho não será enviado sozinho. Antes de descartar, veja a loja encerrada.";
const PLAN_MANAGER =
  "Usar sem conexão faz parte do plano Pro, por isso o envio está parado. Se você acabou de assinar, recarregue a página.";
const RETRY = "Tentar enviar novamente";
const STAY = "Ficar conectado";

const refusal = (reason: string) =>
  Object.assign(new Error("FORBIDDEN"), {
    code: "FORBIDDEN",
    data: { reason },
  });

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

/**
 * A page just loaded over a device with queued work: the runtime has opened no store yet. `open` is what happens when
 * the store of the screen finishes loading.
 */
async function device(queued: readonly string[]) {
  const kept = new Map<string, string>();
  const outboxes = new Map<string, Outbox>();
  const server = new FakeCatalogServer();
  const state: { leaseError: Error | null } = { leaseError: null };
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
    push: () => () => Promise.reject(new TypeError("Failed to fetch")),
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
      isOnline: () => true,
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
  const before = make();
  for (const organizationId of queued) {
    // biome-ignore lint/performance/noAwaitInLoops: the person visits one store at a time
    await before.start(organizationId);
    const lease = await leaseFor(organizationId);
    await outboxOf(organizationId).enqueue({
      baseVersion: null,
      commandId: `${organizationId.slice(0, -2)}${organizationId.slice(-1)}1`,
      deviceId: DEVICE,
      lease,
      organizationId,
      payload: { items: [], occurredAt: NOW.toISOString() },
      type: "sale.confirm",
    });
  }
  await before.stop();
  const runtime = make();
  mocks.runtime = runtime;
  return { open: () => runtime.start(A), state };
}

function rememberStores(
  key: string,
  stores: readonly { id: string; name: string }[]
) {
  window.localStorage.setItem(
    key,
    JSON.stringify(
      stores.map((store) => ({
        role: "owner",
        timezone: "America/Sao_Paulo",
        ...store,
      }))
    )
  );
}

const screenWith = (store: CurrentStore | null) => (
  <CurrentStoreContext.Provider value={store}>
    <LogoutControl />
  </CurrentStoreContext.Provider>
);

/** "Sair" tapped before the store of the screen loaded; `load` is that store arriving with the panel open. */
async function signOutBeforeTheStoreLoads() {
  const view = render(screenWith(null));
  await userEvent.setup().click(screen.getByRole("button", { name: "Sair" }));
  await screen.findByRole("alertdialog", { name: "Trabalho não enviado" });
  return { load: () => view.rerender(screenWith(SCREEN_STORE)) };
}

const rows = () =>
  screen.getAllByRole("listitem").map((row) => row.textContent);
const button = (name: string) => screen.queryByRole("button", { name });
const link = (name: string) => screen.queryByRole("link", { name });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  mocks.runtime = null;
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("a loja da tela carrega com o painel de Sair aberto", () => {
  it("a linha passa ao nome e ao envio, e o foco fica onde estava", async () => {
    const { open } = await device([A]);
    const { load } = await signOutBeforeTheStoreLoads();
    expect(rows()).toEqual([`Outra loja: 1 alteração. ${OTHER_STORE}`]);
    expect(button(RETRY)).toBeNull();
    const stay = screen.getByRole("button", { name: STAY });
    stay.focus();

    await open();
    load();

    expect(rows()).toEqual([`Mercearia da Ana: 1 alteração. ${NOT_STARTED}`]);
    expect(button(RETRY)).not.toBeNull();
    expect(screen.getByRole("button", { name: STAY })).toBe(stay);
    expect(document.activeElement).toBe(stay);
  });

  it("se o botão que tinha o foco sai do painel, o foco fica na caixa dele", async () => {
    const { open, state } = await device([A]);
    const { load } = await signOutBeforeTheStoreLoads();
    load();
    screen.getByRole("button", { name: RETRY }).focus();
    state.leaseError = refusal("entitlement_denied");

    await open();
    load();

    expect(button(RETRY)).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("alertdialog").parentElement
    );
  });

  it("depois de descartar, as linhas não perdem o nome enquanto a página sai", async () => {
    const assign = vi
      .spyOn(window.location, "assign")
      .mockImplementation(() => undefined);
    rememberStores(ORGANIZATIONS_CACHE_KEY, [
      { id: B, name: "Empório do Porto" },
    ]);
    await device([A, B]);
    const { load } = await signOutBeforeTheStoreLoads();
    load();
    const drawn = rows();
    const user = userEvent.setup();

    await user.click(button("Descartar e sair…") as HTMLElement);
    await user.click(button("Descartar e sair") as HTMLElement);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());

    expect(rows()).toEqual(drawn);
  });

  it("com duas lojas, só a da tela muda; a outra continua como outra loja", async () => {
    rememberStores(ORGANIZATIONS_CACHE_KEY, [
      { id: A, name: SCREEN_STORE.name },
      { id: B, name: "Empório do Porto" },
    ]);
    const { open } = await device([A, B]);
    const { load } = await signOutBeforeTheStoreLoads();
    expect(rows()).toEqual([
      `Mercearia da Ana: 1 alteração. ${OTHER_STORE}`,
      `Empório do Porto: 1 alteração. ${OTHER_STORE}`,
    ]);

    await open();
    load();

    expect(rows()).toEqual([
      `Mercearia da Ana: 1 alteração. ${NOT_STARTED}`,
      `Empório do Porto (outra loja): 1 alteração. ${OTHER_STORE}`,
    ]);
  });

  it("encerrada, passa a levar à loja encerrada, sem envio", async () => {
    const { open, state } = await device([A]);
    const { load } = await signOutBeforeTheStoreLoads();
    load();
    state.leaseError = refusal("organization_closed");

    await open();
    load();

    expect(rows()).toEqual([
      `Mercearia da Ana: 1 alteração. ${CLOSED_SEE}Ver a loja encerrada`,
    ]);
    expect(button(RETRY)).toBeNull();
  });

  it("com o envio recusado pelo plano depois de carregar, passa à Assinatura, sem envio nem perder o foco", async () => {
    const { open, state } = await device([A]);
    const { load } = await signOutBeforeTheStoreLoads();
    const stay = screen.getByRole("button", { name: STAY });
    stay.focus();
    load();
    state.leaseError = refusal("entitlement_denied");

    await open();
    load();

    expect(rows()).toEqual([
      `Mercearia da Ana: 1 alteração. ${PLAN_MANAGER}Ver Assinatura`,
    ]);
    expect(link("Ver Assinatura")).not.toBeNull();
    expect(button(RETRY)).toBeNull();
    expect(document.activeElement).toBe(stay);
  });
});
