import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it, vi } from "vitest";
import { signOfflineLease } from "../../lib/offline-lease-token";
import { MemoryOutboxStorage } from "../outbox/memory-storage";
import { Outbox } from "../outbox/outbox";
import { FakeCatalogServer, FakeWriter } from "../test-support";
import { logoutDependencies } from "./logout-dependencies";
import { startLogout } from "./logout-flow";
import {
  type KeyValueStore,
  OfflineRuntime,
  type OpenedStores,
  type RuntimeApi,
} from "./offline-runtime";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const NOW = new Date("2026-10-14T12:00:00.000Z");
const LEASE_MS = 72 * 3_600_000;
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

function memoryKeyValues(): KeyValueStore {
  const data = new Map<string, string>();
  return {
    keys: () => [...data.keys()],
    read: (name) => data.get(name) ?? null,
    remove: (name) => {
      data.delete(name);
    },
    write: (name, value) => {
      data.set(name, value);
    },
  };
}

function setup() {
  const server = new FakeCatalogServer();
  const network = { online: true };
  const keyValues = memoryKeyValues();
  const storeOf = new Map<string, { outbox: Outbox; writer: FakeWriter }>();
  const purged: { discardPending: boolean; key: string }[] = [];
  const wiped: string[] = [];
  const owners = new Map<string, string>();
  let devices = 0;
  const api: RuntimeApi = {
    deviceIsMine: (deviceId) =>
      Promise.resolve(owners.get(deviceId) === userId),
    issueLease: async (deviceId, org) => {
      const expiresAt = new Date(NOW.getTime() + LEASE_MS);
      return {
        expiresAt: expiresAt.toISOString(),
        lease: await signOfflineLease(
          buildOfflineLeaseClaims({
            capabilities: ["product:create"],
            deviceId,
            epoch: 0,
            expiresAt,
            grantId: uuid(900),
            issuedAt: NOW,
            organizationId: org,
            userId,
          }),
          key
        ),
      };
    },
    push: () => (input) => server.push(input),
    registerDevice: () => {
      devices += 1;
      const id = uuid(700 + devices);
      owners.set(id, userId);
      return Promise.resolve(id);
    },
    sessionUserId: () => Promise.resolve(userId),
    signedInSession: () => Promise.resolve({ sessionId: null, userId }),
    source: () => server,
  };
  const runtime = new OfflineRuntime({
    api,
    isOnline: () => network.online,
    keyValues,
    namespaceFor: (user, org) =>
      Promise.resolve({
        coordinatorName: `c-${user}-${org}`,
        databaseFile: `d-${user}-${org}`,
        key: `${user}-${org}`,
        organizationId: org,
        userId: user,
      }),
    now: () => NOW,
    openStores: (namespace, deviceId) => {
      const value = storeOf.get(namespace.key) ?? {
        outbox: new Outbox({
          deviceId,
          now: () => NOW,
          organizationId: namespace.organizationId,
          storage: new MemoryOutboxStorage(),
          userId: namespace.userId,
        }),
        writer: new FakeWriter(),
      };
      storeOf.set(namespace.key, value);
      const opened: OpenedStores = { close: () => undefined, ...value };
      return Promise.resolve(opened);
    },
    outboxOnDisk: () => Promise.resolve(false),
    purge: (namespace, options) => {
      purged.push({ ...options, key: namespace.key });
      return Promise.resolve();
    },
    schedule: () => () => undefined,
    wipeCollections: (namespace) => {
      wiped.push(namespace.key);
      return Promise.resolve();
    },
  });
  return { keyValues, network, purged, runtime, wiped };
}

/** One tap on "Sair": the dependencies are read again each time, as the screen does. */
async function tapSair(
  runtime: OfflineRuntime,
  effects: { leave: () => void; signOut: () => Promise<void> }
) {
  const deps = await logoutDependencies(runtime, {
    ...effects,
    revoke: () => Promise.resolve({ endedCurrentSession: false }),
  });
  expect(deps).not.toBeNull();
  if (!deps) {
    throw new Error("no dependencies");
  }
  return await startLogout(deps);
}

describe("Sair again after the session did not end", () => {
  it("ends the session on the second tap without purging again, and a second failure leaves Sair available", async () => {
    const { purged, runtime, wiped } = setup();
    await runtime.start(organizationId);
    expect(runtime.getSnapshot().phase).toBe("ready");

    const leave = vi.fn();
    const signOut = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("sign_out_failed"))
      .mockRejectedValueOnce(new Error("sign_out_failed"))
      .mockResolvedValue();

    expect(await tapSair(runtime, { leave, signOut })).toEqual({
      status: "sign_out_failed",
    });
    expect(purged).toEqual([
      { discardPending: false, key: `${userId}-${organizationId}` },
    ]);
    expect(runtime.getSnapshot().phase).toBe("off");
    expect(runtime.currentDeviceId()).toBeNull();
    expect(await runtime.inspectLogout()).toEqual({
      readable: true,
      workspaces: [],
    });
    expect(leave).not.toHaveBeenCalled();

    expect(await tapSair(runtime, { leave, signOut })).toEqual({
      status: "sign_out_failed",
    });
    expect(leave).not.toHaveBeenCalled();

    expect(await tapSair(runtime, { leave, signOut })).toEqual({
      status: "signed_out",
    });
    expect(signOut).toHaveBeenCalledTimes(3);
    expect(leave).toHaveBeenCalledTimes(1);
    expect(purged).toHaveLength(1);
    expect(wiped).toEqual([]);
  });

  it("the second tap with the connection down does not end the session or touch anything", async () => {
    const { network, purged, runtime } = setup();
    await runtime.start(organizationId);
    const leave = vi.fn();
    const signOut = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("sign_out_failed"))
      .mockResolvedValue();
    await tapSair(runtime, { leave, signOut });

    network.online = false;
    const deps = await logoutDependencies(runtime, {
      leave,
      revoke: () => Promise.resolve({ endedCurrentSession: false }),
      signOut,
    });
    expect(deps).toBeNull();
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(purged).toHaveLength(1);

    network.online = true;
    expect(await tapSair(runtime, { leave, signOut })).toEqual({
      status: "signed_out",
    });
    expect(purged).toHaveLength(1);
  });
});
