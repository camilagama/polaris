import { ORPCError } from "@orpc/client";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it, vi } from "vitest";
import { signOfflineLease } from "../../lib/offline-lease-token";
import { attemptLogout } from "../logout-guard";
import { MemoryOutboxStorage } from "../outbox/memory-storage";
import { Outbox } from "../outbox/outbox";
import { createOfflineProduct } from "../product-create";
import { FakeCatalogServer, FakeWriter } from "../test-support";
import { RECOGNIZING_PLAN_TEXT } from "./devices-model";
import {
  type KeyValueStore,
  OfflineRuntime,
  type OpenedStores,
  PLAN_REFUSED_REASON,
  type RuntimeApi,
} from "./offline-runtime";
import { syncStatusLabel } from "./sync-status";

const key = { id: "k1", secret: "s".repeat(40) };
const USER = "user-1";
const ORG = "org-1";
const HOUR = 3_600_000;
const START = new Date("2026-10-14T12:00:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const DEVICE_KEY = "polaris.offline.device";
const LEASE_KEY = `polaris.offline.lease.${USER}.${ORG}`;
const REFUSAL_KEY = `polaris.offline.plan-refused.${USER}.${ORG}`;

/** The refusal as the client gets it from `lease.issue`: the server sends the plan as a conflict. */
const planRefusal = () =>
  new ORPCError("CONFLICT", { data: { reason: "entitlement_denied" } });

function world() {
  const server = new FakeCatalogServer();
  const network = { online: true };
  const plan: { offline: boolean } = { offline: true };
  const session = { user: USER };
  /** What the next lease request throws, whatever the plan says. */
  const next: { failure?: Error } = {};
  const calls = { issueLease: 0, push: 0 };
  let clock = new Date(START);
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
  const disk = new Map<
    string,
    { storage: MemoryOutboxStorage; writer: FakeWriter }
  >();
  const erased: string[] = [];
  const timers: { at: number; callback: () => void; cancelled: boolean }[] = [];
  const api: RuntimeApi = {
    deviceIsMine: () => Promise.resolve(true),
    issueLease: async (deviceId, organizationId) => {
      calls.issueLease += 1;
      if (next.failure) {
        throw next.failure;
      }
      if (!plan.offline) {
        throw planRefusal();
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
            organizationId,
            userId: USER,
          }),
          key
        ),
      };
    },
    push: () => (input) => {
      calls.push += 1;
      return server.push(input);
    },
    registerDevice: () => Promise.resolve(uuid(701)),
    sessionUserId: () => Promise.resolve(session.user),
    signedInSession: () => Promise.resolve({ sessionId: null, userId: USER }),
    source: () => server,
  };
  /** A closed connection refuses every read, as the IndexedDB one of the queue does. */
  const openStores = (
    namespace: { key: string; organizationId: string; userId: string },
    deviceId: string
  ): Promise<OpenedStores> => {
    const kept = disk.get(namespace.key) ?? {
      storage: new MemoryOutboxStorage(),
      writer: new FakeWriter(),
    };
    disk.set(namespace.key, kept);
    const outbox = new Outbox({
      deviceId,
      now: () => clock,
      organizationId: namespace.organizationId,
      storage: kept.storage,
      userId: namespace.userId,
    });
    const read = outbox.snapshot.bind(outbox);
    let open = true;
    outbox.snapshot = () =>
      open ? read() : Promise.reject(new Error("InvalidStateError"));
    return Promise.resolve({
      close: () => {
        open = false;
      },
      outbox,
      writer: kept.writer,
    });
  };
  const make = () =>
    new OfflineRuntime({
      api,
      deviceLabel: null,
      isOnline: () => network.online,
      keyValues,
      namespaceFor: (user, organizationId) =>
        Promise.resolve({
          coordinatorName: `c-${user}-${organizationId}`,
          databaseFile: `d-${user}-${organizationId}`,
          key: `${user}-${organizationId}`,
          organizationId,
          userId: user,
        }),
      now: () => clock,
      openStores,
      outboxOnDisk: () => Promise.resolve(disk.size > 0),
      purge: (namespace) => {
        erased.push(namespace.key);
        return Promise.resolve();
      },
      schedule: (callback, delayMs) => {
        const timer = {
          at: clock.getTime() + delayMs,
          callback,
          cancelled: false,
        };
        timers.push(timer);
        return () => {
          timer.cancelled = true;
        };
      },
      wipeCollections: (namespace) => {
        erased.push(namespace.key);
        return Promise.resolve();
      },
    });
  return {
    advance: (hours: number) => {
      clock = new Date(clock.getTime() + hours * HOUR);
    },
    calls,
    data,
    erased,
    fireDueTimers: () => {
      for (const timer of timers.splice(0)) {
        if (timer.cancelled) {
          continue;
        }
        if (timer.at <= clock.getTime()) {
          timer.callback();
        } else {
          timers.push(timer);
        }
      }
    },
    make,
    network,
    next,
    plan,
    session,
  };
}

/** Online once (device and lease), then offline with one product queued. */
async function queuedOffline() {
  const w = world();
  const runtime = w.make();
  await runtime.start(ORG);
  w.network.online = false;
  const context = runtime.context();
  if (!context) {
    throw new Error("not ready");
  }
  await createOfflineProduct({
    ...context,
    input: { name: "Camiseta" },
    newCommandId: () => uuid(101),
    newProductId: () => uuid(201),
    newVariantId: () => uuid(301),
  });
  await runtime.refreshCounts();
  return { outbox: context.outbox, runtime, w };
}

/** The app opened with the access already past its end, with no network. */
async function openedExpired() {
  const { runtime: first, w } = await queuedOffline();
  await first.stop();
  w.advance(73);
  const runtime = w.make();
  await runtime.start(ORG);
  expect(runtime.getSnapshot().phase).toBe("expired");
  return { runtime, w };
}

function expectPlanState(
  runtime: OfflineRuntime,
  w: ReturnType<typeof world>
): void {
  expect(runtime.getSnapshot()).toMatchObject({
    bootstrapped: false,
    counts: { pending: 1, rejected: 0, sending: 0 },
    expiredWhileOpen: false,
    leaseExpiresAt: null,
    phase: "unavailable",
    reason: PLAN_REFUSED_REASON,
    renewalRefused: false,
    sessionRefused: false,
    syncing: false,
  });
  expect(runtime.context()).toBeNull();
  expect(runtime.sendBarrier(ORG)).toBe("plan");
  expect(syncStatusLabel(runtime.getSnapshot())).toMatchObject({
    short: "Só com conexão",
    text: RECOGNIZING_PLAN_TEXT,
    tone: "plan",
  });
  // the device, the lease and the copy are all still there
  expect(w.data.get(DEVICE_KEY)).toBe(uuid(701));
  expect(w.data.get(LEASE_KEY)).toBeDefined();
  expect(w.data.get(REFUSAL_KEY)).toBeDefined();
  expect(w.erased).toEqual([]);
  expect(w.calls.push).toBe(0);
}

async function queuedOnDisk(runtime: OfflineRuntime): Promise<number> {
  const [workspace] = await runtime.logoutWorkspaces();
  return (await workspace?.outbox.snapshot())?.commands.length ?? 0;
}

describe("the plan stopped including offline use, found by the renewal of an expired access", () => {
  it("access that ends with the app open and online: unavailable by the plan, as at opening, with the queue kept", async () => {
    const { runtime, w } = await queuedOffline();
    w.plan.offline = false;
    w.network.online = true;
    w.advance(72);

    w.fireDueTimers();

    await vi.waitFor(() =>
      expect(runtime.getSnapshot().phase).toBe("unavailable")
    );
    expectPlanState(runtime, w);
    expect(await queuedOnDisk(runtime)).toBe(1);
  });

  it("access that ended offline with the app open: the sync after the network returns lands on the same state", async () => {
    const { runtime, w } = await queuedOffline();
    w.advance(72);
    w.fireDueTimers();
    w.plan.offline = false;
    w.network.online = true;

    await runtime.syncNow();

    expectPlanState(runtime, w);
    expect(await queuedOnDisk(runtime)).toBe(1);
  });

  it("app opened already expired: the same state when the network returns", async () => {
    const { runtime, w } = await openedExpired();
    w.plan.offline = false;
    w.network.online = true;

    await runtime.syncNow();

    expectPlanState(runtime, w);
    expect(await queuedOnDisk(runtime)).toBe(1);
  });

  it("asks no lease again while the page stays open", async () => {
    const { runtime, w } = await openedExpired();
    w.plan.offline = false;
    w.network.online = true;
    await runtime.syncNow();
    const asked = w.calls.issueLease;

    await runtime.syncNow();
    await runtime.syncNow();

    expect(w.calls.issueLease).toBe(asked);
    expect(runtime.getSnapshot().reason).toBe(PLAN_REFUSED_REASON);
  });

  it("with the plan back, opening again renews and sends the queue", async () => {
    const { runtime, w } = await openedExpired();
    w.plan.offline = false;
    w.network.online = true;
    await runtime.syncNow();
    expectPlanState(runtime, w);
    await runtime.stop();

    w.plan.offline = true;
    const later = w.make();
    await later.start(ORG);
    await later.syncNow();

    expect(later.getSnapshot()).toMatchObject({
      counts: { pending: 0, rejected: 0, sending: 0 },
      phase: "ready",
      reason: null,
    });
    expect(w.calls.push).toBe(1);
    expect(w.data.get(REFUSAL_KEY)).toBeUndefined();
  });

  it("'Sair' whose own send meets the refusal: nothing was sent, and the queue can still be read", async () => {
    const { runtime, w } = await openedExpired();
    w.plan.offline = false;
    w.network.online = true;

    const outcome = await attemptLogout(await runtime.logoutWorkspaces());

    expect(outcome).toMatchObject({
      blocked: [{ pending: 1, total: 1, unsent: "not_started" }],
      status: "blocked",
    });
    expectPlanState(runtime, w);
  });

  it("a later 'Sair' goes as after a refused opening: the copy goes, the queue stays", async () => {
    const { runtime, w } = await openedExpired();
    w.plan.offline = false;
    w.network.online = true;
    await runtime.syncNow();

    const outcome = await attemptLogout(await runtime.logoutWorkspaces());

    expect(outcome).toMatchObject({
      blocked: [{ pending: 1, unsent: "not_started" }],
      status: "blocked",
    });
    expect(w.erased).toEqual([`${USER}-${ORG}`]);
    expect(await queuedOnDisk(runtime)).toBe(1);
  });

  it("another person signed in meanwhile does not get this queue on 'Sair'", async () => {
    const { runtime, w } = await openedExpired();
    w.plan.offline = false;
    w.network.online = true;
    await runtime.syncNow();
    w.session.user = "user-2";

    expect(await runtime.inspectLogout()).toEqual({
      readable: true,
      workspaces: [],
    });
  });

  it("a conflict for another reason still keeps the expired notice", async () => {
    const { runtime, w } = await openedExpired();
    w.next.failure = new ORPCError("CONFLICT", {
      data: { reason: "offline_lease_not_available" },
    });
    w.network.online = true;

    await runtime.syncNow();

    expect(runtime.getSnapshot()).toMatchObject({
      phase: "expired",
      renewalRefused: true,
    });
  });
});
