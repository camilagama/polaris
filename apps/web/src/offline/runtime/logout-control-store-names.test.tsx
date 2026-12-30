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
import { CLOSED_STORES_KEY } from "../../organization/closed-stores-memory";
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

const UP_TO_COUNT = /^.*?alteraç(ão|ões)\./;
const NOW = new Date("2026-12-29T15:00:00.000Z");
const USER = "usuario-a";
const DEVICE = "0199c2d0-0000-7000-8000-0000000000d1";
const A = "0199c2d0-0000-7000-8000-00000000000a";
const B = "0199c2d0-0000-7000-8000-00000000000b";
const C = "0199c2d0-0000-7000-8000-00000000000c";
const SCREEN_STORE: CurrentStore = {
  billingSelfService: true,
  name: "Mercearia da Ana",
  organizationId: A,
  role: "owner",
  timezone: "America/Sao_Paulo",
};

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
  const api: RuntimeApi = {
    deviceIsMine: () => Promise.resolve(true),
    issueLease: async (_deviceId, organizationId) => ({
      expiresAt: new Date(NOW.getTime() + 24 * 3_600_000).toISOString(),
      lease: await leaseFor(organizationId),
    }),
    push: () => () => Promise.reject(new Error("offline")),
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
  const queue = async (organizationId: string, commands: number) => {
    const lease = await leaseFor(organizationId);
    for (let n = 1; n <= commands; n += 1) {
      // biome-ignore lint/performance/noAwaitInLoops: commands are queued in order
      await outboxOf(organizationId).enqueue({
        baseVersion: null,
        commandId: `${organizationId.slice(0, -2)}${organizationId.slice(-1)}${n}`,
        deviceId: DEVICE,
        lease,
        organizationId,
        payload: { items: [], occurredAt: NOW.toISOString() },
        type: "sale.confirm",
      });
    }
  };
  return { make, queue };
}

/** The last store of the list is the one left open; `stopped` is a new page, with the runtime holding nothing. */
async function device(
  queued: readonly (readonly [string, number])[],
  { stopped = false } = {}
) {
  const w = browser();
  const runtime = w.make();
  for (const [organizationId, commands] of queued) {
    // biome-ignore lint/performance/noAwaitInLoops: the person visits one store at a time
    await runtime.start(organizationId);
    await w.queue(organizationId, commands);
  }
  if (stopped) {
    await runtime.stop();
    mocks.runtime = w.make();
    return;
  }
  await runtime.start(A);
  mocks.runtime = runtime;
}

function rememberStores(stores: readonly (readonly [string, string])[]) {
  window.localStorage.setItem(
    ORGANIZATIONS_CACHE_KEY,
    JSON.stringify(
      stores.map(([id, name]) => ({
        id,
        name,
        role: "owner",
        timezone: "America/Sao_Paulo",
      }))
    )
  );
}

async function signOut(store: CurrentStore | null = SCREEN_STORE) {
  render(
    <CurrentStoreContext.Provider value={store}>
      <LogoutControl />
    </CurrentStoreContext.Provider>
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Sair" }));
  return await screen.findByRole("alertdialog", {
    name: "Trabalho não enviado",
  });
}

/** Each row of the panel up to its count: "Loja: N alteração.". */
const rows = () =>
  screen
    .getAllByRole("listitem")
    .map((row) => row.textContent?.match(UP_TO_COUNT)?.[0]);

const expectNoIdentifier = () => {
  for (const id of [A, B, C]) {
    expect(document.body.textContent).not.toContain(id);
  }
};

let assign: ReturnType<typeof vi.spyOn>;

async function discardAndLeave() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Descartar e sair…" }));
  await user.click(screen.getByRole("button", { name: "Descartar e sair" }));
  await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  mocks.fetch.mockReset();
  mocks.fetch.mockResolvedValue({ ok: true });
  mocks.runtime = null;
  window.localStorage.clear();
  assign = vi
    .spyOn(window.location, "assign")
    .mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("o nome da loja no trabalho não enviado", () => {
  it("a loja aberta é dita pelo nome, mesmo sem lista lembrada", async () => {
    await device([[A, 1]]);

    await signOut();

    expect(rows()).toEqual(["Mercearia da Ana: 1 alteração."]);
    expectNoIdentifier();
  });

  it("a loja da lista lembrada leva o nome e (outra loja)", async () => {
    rememberStores([
      [A, "Mercearia da Ana"],
      [B, "Empório do Porto"],
    ]);
    await device([
      [B, 2],
      [A, 1],
    ]);

    await signOut();

    expect(rows()).toEqual([
      "Mercearia da Ana: 1 alteração.",
      "Empório do Porto (outra loja): 2 alterações.",
    ]);
    expectNoIdentifier();
  });

  it("a loja encerrada lembrada leva o nome", async () => {
    window.localStorage.setItem(
      CLOSED_STORES_KEY,
      JSON.stringify([{ id: B, name: "Loja Antiga" }])
    );
    await device([[B, 1]]);

    await signOut();

    expect(rows()).toEqual(["Loja Antiga (outra loja): 1 alteração."]);
    expectNoIdentifier();
  });

  it("duas lojas sem nome conhecido são duas linhas de Outra loja", async () => {
    const error = vi.spyOn(console, "error");
    await device([
      [B, 1],
      [C, 2],
    ]);

    await signOut();

    expect(rows()).toEqual([
      "Outra loja: 1 alteração.",
      "Outra loja: 2 alterações.",
    ]);
    expectNoIdentifier();
    expect(error).not.toHaveBeenCalled();
  });

  it("duas lojas com o mesmo nome são duas linhas, cada uma com a sua contagem", async () => {
    const error = vi.spyOn(console, "error");
    rememberStores([
      [B, "Filial"],
      [C, "Filial"],
    ]);
    await device([
      [B, 1],
      [C, 2],
    ]);

    await signOut();

    expect(rows()).toEqual([
      "Filial (outra loja): 1 alteração.",
      "Filial (outra loja): 2 alterações.",
    ]);
    expect(error).not.toHaveBeenCalled();
  });

  it("com o runtime parado, as que não são a da tela levam (outra loja)", async () => {
    rememberStores([[B, "Empório do Porto"]]);
    await device(
      [
        [A, 1],
        [B, 2],
      ],
      { stopped: true }
    );

    await signOut();

    expect(rows()).toEqual([
      "Mercearia da Ana: 1 alteração.",
      "Empório do Porto (outra loja): 2 alterações.",
    ]);
    expectNoIdentifier();
  });

  it("sem loja na tela e com o runtime parado, nenhuma é outra loja", async () => {
    rememberStores([[B, "Empório do Porto"]]);
    await device([[B, 1]], { stopped: true });

    await signOut(null);

    expect(rows()).toEqual(["Empório do Porto: 1 alteração."]);
    expectNoIdentifier();
  });

  it.each([
    ["texto que não é JSON", "{"],
    ["um valor que não é lista", '{"id":1}'],
    ["itens sem nome", `[null,{"id":"${B}"},{"id":"${B}","name":7}]`],
  ])(
    "memória estragada (%s): o painel abre e a saída segue",
    async (_case, raw) => {
      window.localStorage.setItem(ORGANIZATIONS_CACHE_KEY, raw);
      window.localStorage.setItem(CLOSED_STORES_KEY, raw);
      await device([[B, 1]]);

      await signOut();

      expect(rows()).toEqual(["Outra loja: 1 alteração."]);
      await discardAndLeave();
    }
  );

  it("memória que falha ao ser lida: o painel abre com Outra loja e a saída segue", async () => {
    rememberStores([[B, "Empório do Porto"]]);
    await device([[B, 1]]);
    const getItem = vi.fn(() => {
      throw new Error("blocked");
    });
    vi.stubGlobal("localStorage", {
      getItem,
      removeItem: () => undefined,
      setItem: () => undefined,
    });

    await signOut();

    expect(getItem).toHaveBeenCalled();
    expect(rows()).toEqual(["Outra loja: 1 alteração."]);
    expectNoIdentifier();
    await discardAndLeave();
  });
});
