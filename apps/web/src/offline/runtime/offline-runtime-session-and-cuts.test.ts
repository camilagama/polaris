import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../../lib/offline-lease-token";
import { MemoryOutboxStorage } from "../outbox/memory-storage";
import { Outbox } from "../outbox/outbox";
import { FakeCatalogServer, FakeWriter } from "../test-support";
import {
  type KeyValueStore,
  OfflineRuntime,
  type OpenedStores,
  PLAN_REFUSED_REASON,
  type RuntimeApi,
} from "./offline-runtime";

const key = { id: "k1", secret: "s".repeat(40) };
const USER = "user-1";
const ORG = "org-1";
const HOUR = 3_600_000;
const START = new Date("2026-10-14T12:00:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const SESSION_USER = "polaris.offline.session-user";
const DEVICE = "polaris.offline.device";

function lite() {
  const server = new FakeCatalogServer();
  const data = new Map<string, string>();
  const keyValues: KeyValueStore = {
    keys: () => [...data.keys()],
    read: (name) => data.get(name) ?? null,
    remove: (name) => {
      data.delete(name);
    },
    write: (name, value) => {
      data.set(name, value);
    },
  };
  let clock = new Date(START);
  const calls = { issueLease: 0 };
  const sessionFresh: boolean[] = [];
  const failures = { issueLease: [] as Error[] };
  const stores = new Map<string, { outbox: Outbox; writer: FakeWriter }>();
  const api: RuntimeApi = {
    deviceIsMine: () => Promise.resolve(true),
    issueLease: async (deviceId, org) => {
      calls.issueLease += 1;
      const failure = failures.issueLease.shift();
      if (failure) {
        throw failure;
      }
      const expiresAt = new Date(clock.getTime() + 72 * HOUR);
      return {
        expiresAt: expiresAt.toISOString(),
        lease: await signOfflineLease(
          buildOfflineLeaseClaims({
            capabilities: ["product:create"],
            deviceId,
            epoch: 0,
            expiresAt,
            grantId: uuid(900),
            issuedAt: clock,
            organizationId: org,
            userId: USER,
          }),
          key
        ),
      };
    },
    push: () => (input) => server.push(input),
    registerDevice: () => Promise.resolve(uuid(701)),
    sessionUserId: (lookup) => {
      sessionFresh.push(lookup?.fresh === true);
      return Promise.resolve(USER);
    },
    signedInSession: () => Promise.resolve({ sessionId: null, userId: USER }),
    source: () => server,
  };
  const make = () =>
    new OfflineRuntime({
      api,
      deviceLabel: null,
      isOnline: () => true,
      keyValues,
      namespaceFor: (user, org) =>
        Promise.resolve({
          coordinatorName: `c-${user}-${org}`,
          databaseFile: `d-${user}-${org}`,
          key: `${user}-${org}`,
          organizationId: org,
          userId: user,
        }),
      now: () => clock,
      openDataChannel: () => ({
        close: () => undefined,
        post: () => undefined,
        subscribe: () => () => undefined,
      }),
      openStores: (namespace, deviceId) => {
        const value = stores.get(namespace.key) ?? {
          outbox: new Outbox({
            deviceId,
            now: () => clock,
            organizationId: namespace.organizationId,
            storage: new MemoryOutboxStorage(),
            userId: namespace.userId,
          }),
          writer: new FakeWriter(),
        };
        stores.set(namespace.key, value);
        const opened: OpenedStores = { close: () => undefined, ...value };
        return Promise.resolve(opened);
      },
      outboxOnDisk: () => Promise.resolve(false),
      purge: () => Promise.resolve(),
      schedule: () => () => undefined,
      wipeCollections: () => Promise.resolve(),
    });
  return {
    advanceMs: (ms: number) => {
      clock = new Date(clock.getTime() + ms);
    },
    calls,
    failures,
    keyValues,
    make,
    sessionFresh,
  };
}

describe("a session that the server ended, told by a screen", () => {
  it("forgets who was signed in, and keeps the device: the person signs in again on the same device", async () => {
    const w = lite();
    const runtime = w.make();
    await runtime.start(ORG);
    const device = w.keyValues.read(DEVICE);
    expect(device).not.toBeNull();
    expect(w.keyValues.read(SESSION_USER)).toBe(USER);

    await runtime.dropSessionCopy();

    expect(w.keyValues.read(SESSION_USER)).toBeNull();
    expect(w.keyValues.read(DEVICE)).toBe(device);
    expect(runtime.currentDeviceId()).toBe(device);
  });
});

describe("whose logout it is when the runtime holds nothing", () => {
  it("is asked of the server fresh, never from what a screen read in the last seconds", async () => {
    const w = lite();
    const inspection = await w.make().inspectLogout();
    expect(inspection).toEqual({ readable: true, workspaces: [] });
    expect(w.sessionFresh).toEqual([true]);
  });
});

describe("the refusal of the plan, remembered between page loads", () => {
  it("still holds 4 minutes and a half later: the lease is not asked again", async () => {
    const w = lite();
    w.failures.issueLease.push(
      Object.assign(new Error("conflict"), {
        data: { reason: "entitlement_denied" },
      })
    );
    const first = w.make();
    await first.start(ORG);
    expect(first.getSnapshot().reason).toBe(PLAN_REFUSED_REASON);
    expect(w.calls.issueLease).toBe(1);

    w.advanceMs(4.5 * 60_000);
    const later = w.make();
    await later.start(ORG);
    expect(w.calls.issueLease).toBe(1);
    expect(later.getSnapshot().reason).toBe(PLAN_REFUSED_REASON);
  });

  it("is over 5 minutes and a half later: the lease is asked again", async () => {
    const w = lite();
    w.failures.issueLease.push(
      Object.assign(new Error("conflict"), {
        data: { reason: "entitlement_denied" },
      })
    );
    await w.make().start(ORG);
    expect(w.calls.issueLease).toBe(1);

    w.advanceMs(5.5 * 60_000);
    const later = w.make();
    await later.start(ORG);
    expect(w.calls.issueLease).toBe(2);
    expect(later.getSnapshot().reason).toBeNull();
  });
});
