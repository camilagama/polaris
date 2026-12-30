// @vitest-environment happy-dom
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ORGANIZATIONS_CACHE_KEY } from "../../lib/current-organization-model";
import { signOfflineLease } from "../../lib/offline-lease-token";
import { CLOSED_STORES_KEY } from "../../organization/closed-stores-memory";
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
const X = "0199c2d0-0000-7000-8000-00000000000a";
const Y = "0199c2d0-0000-7000-8000-00000000000b";
const STORE_X = { id: X, name: "Mercearia da Ana" };
const STORE_Y = { id: Y, name: "Empório do Porto" };

const CLOSED =
  "Esta loja foi encerrada: o que ficou neste aparelho não será enviado sozinho.";
const OTHER_STORE = "Daqui não dá para enviar o que é desta loja.";

/** The real runtime over a device with one command queued in each store, and none of them open. */
async function device() {
  const kept = new Map<string, string>();
  const outboxes = new Map<string, Outbox>();
  const server = new FakeCatalogServer();
  const leaseFor = (organizationId: string) =>
    signOfflineLease(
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
  const api: RuntimeApi = {
    deviceIsMine: () => Promise.resolve(true),
    issueLease: async (_deviceId, organizationId) => ({
      expiresAt: new Date(NOW.getTime() + 24 * 3_600_000).toISOString(),
      lease: await leaseFor(organizationId),
    }),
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
  for (const organizationId of [X, Y]) {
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
  mocks.runtime = make();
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

/** "Sair" on the panel of the closed store, where no store is on screen. */
async function signOutOnClosedPanel(address = `/loja-encerrada?loja=${X}`) {
  await device();
  window.history.replaceState(null, "", address);
  render(<LogoutControl />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Sair" }));
  await screen.findByRole("alertdialog", { name: "Trabalho não enviado" });
}

const rows = () =>
  screen.getAllByRole("listitem").map((row) => row.textContent);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  mocks.runtime = null;
  window.localStorage.clear();
  rememberStores(CLOSED_STORES_KEY, [STORE_X, STORE_Y]);
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  vi.useRealTimers();
});

describe("no painel de uma loja encerrada, outra que já reabriu", () => {
  it("não é dita encerrada; a do painel continua sendo", async () => {
    // the list of active stores names both: the one of the panel may be newer as closed, the other is open again
    rememberStores(ORGANIZATIONS_CACHE_KEY, [STORE_X, STORE_Y]);

    await signOutOnClosedPanel();

    expect(rows()).toEqual([
      `Mercearia da Ana: 1 alteração. ${CLOSED}`,
      `Empório do Porto: 1 alteração. ${OTHER_STORE}`,
    ]);
  });

  it("no painel sem loja no endereço, que relê todas, as duas seguem encerradas", async () => {
    rememberStores(ORGANIZATIONS_CACHE_KEY, [STORE_X, STORE_Y]);

    await signOutOnClosedPanel("/loja-encerrada");

    expect(rows()).toEqual([
      `Mercearia da Ana: 1 alteração. ${CLOSED}`,
      `Empório do Porto: 1 alteração. ${CLOSED}`,
    ]);
  });

  it("fora da lista de ativas, a outra segue dita encerrada", async () => {
    rememberStores(ORGANIZATIONS_CACHE_KEY, [STORE_X]);

    await signOutOnClosedPanel();

    expect(rows()).toEqual([
      `Mercearia da Ana: 1 alteração. ${CLOSED}`,
      `Empório do Porto: 1 alteração. ${CLOSED}`,
    ]);
  });
});
