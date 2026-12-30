import { ORPCError } from "@orpc/client";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it, vi } from "vitest";
import { signOfflineLease } from "../../lib/offline-lease-token";
import { attemptLogout } from "../logout-guard";
import { MemoryOutboxStorage } from "../outbox/memory-storage";
import { Outbox } from "../outbox/outbox";
import { createOfflineProduct } from "../product-create";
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
const DEVICE_KEY = "polaris.offline.device";
const LEASE_KEY = `polaris.offline.lease.${USER}.${ORG}`;
const REFUSAL_KEY = `polaris.offline.plan-refused.${USER}.${ORG}`;
const NAMESPACE = `${USER}-${ORG}`;

/** The refusal as the client gets it from `lease.issue`: the server sends the plan as a conflict. */
const planRefusal = () =>
  new ORPCError("CONFLICT", { data: { reason: "entitlement_denied" } });

function deferred() {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function world() {
  const server = new FakeCatalogServer();
  const calls = { issueLease: 0, posts: 0, pull: 0, push: 0 };
  /** What the next lease request of the store throws. */
  const next: { failure?: Error | undefined } = {};
  /** Holds the next lease request, or the next opening of the stores. */
  const gates: {
    issueLease?: Promise<void> | undefined;
    openStores?: Promise<void> | undefined;
  } = {};
  /** The push refuses the first command as made under an access that no longer stands. */
  const push: { refuses: boolean } = { refuses: false };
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
  const source = Object.create(server) as FakeCatalogServer;
  source.pull = (cursor, limit) => {
    calls.pull += 1;
    return server.pull(cursor, limit);
  };
  const api: RuntimeApi = {
    deviceIsMine: () => Promise.resolve(true),
    issueLease: async (deviceId, organizationId) => {
      calls.issueLease += 1;
      const { failure } = next;
      next.failure = undefined;
      const gate = gates.issueLease;
      gates.issueLease = undefined;
      await gate;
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
            organizationId,
            userId: USER,
          }),
          key
        ),
      };
    },
    push: () => (input) => {
      calls.push += 1;
      if (!push.refuses) {
        return server.push(input);
      }
      return Promise.resolve({
        results: input.commands.map((command, index) => ({
          code: index === 0 ? "authorization_revoked" : null,
          commandId: command.commandId,
          replayed: false,
          result: null,
          status:
            index === 0 ? ("rejected" as const) : ("not_processed" as const),
        })),
      });
    },
    registerDevice: () => Promise.resolve(uuid(701)),
    sessionUserId: () => Promise.resolve(USER),
    signedInSession: () => Promise.resolve({ sessionId: null, userId: USER }),
    source: () => source,
  };
  /** A closed connection refuses every read, as the IndexedDB one of the queue does. */
  const openStores = (
    namespace: { key: string; organizationId: string; userId: string },
    deviceId: string
  ): Promise<OpenedStores> => {
    const gate = gates.openStores;
    gates.openStores = undefined;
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
    const readMeta = kept.writer.readMeta.bind(kept.writer);
    const writer = Object.create(kept.writer) as FakeWriter;
    // the opening is held after it took the stores, at its first read of them
    writer.readMeta = async () => {
      await gate;
      return await readMeta();
    };
    return Promise.resolve({
      close: () => {
        open = false;
      },
      outbox,
      writer,
    });
  };
  const make = () =>
    new OfflineRuntime({
      api,
      deviceLabel: null,
      isOnline: () => true,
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
      openDataChannel: () => ({
        close: () => undefined,
        post: () => {
          calls.posts += 1;
        },
        subscribe: () => () => undefined,
      }),
      openStores,
      outboxOnDisk: () => Promise.resolve(disk.size > 0),
      purge: (namespace) => {
        erased.push(namespace.key);
        return Promise.resolve();
      },
      schedule: () => () => undefined,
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
    gates,
    make,
    next,
    push,
  };
}

/**
 * Two products queued under a first access; the app opens again under a new one, and the server now refuses the first
 * command as made under an access that no longer stands: only asking for another access tells why.
 */
async function queuedUnderOldAccess() {
  const w = world();
  const first = w.make();
  await first.start(ORG);
  const context = first.context();
  if (!context) {
    throw new Error("not ready");
  }
  for (const [n, name] of ["Camiseta", "Calça"].entries()) {
    // biome-ignore lint/performance/noAwaitInLoops: queued in order
    await createOfflineProduct({
      ...context,
      input: { name },
      newCommandId: () => uuid(101 + n),
      newProductId: () => uuid(201 + n),
      newVariantId: () => uuid(301 + n),
    });
  }
  await first.stop();
  w.advance(1);
  w.data.delete(LEASE_KEY);
  const runtime = w.make();
  await runtime.start(ORG);
  expect(runtime.getSnapshot()).toMatchObject({
    counts: { pending: 2, rejected: 0 },
    phase: "ready",
  });
  w.push.refuses = true;
  return { runtime, w };
}

async function commandsKept(runtime: OfflineRuntime): Promise<number> {
  const [workspace] = await runtime.logoutWorkspaces();
  return (await workspace?.outbox.snapshot())?.commands.length ?? 0;
}

describe("a command refused under an old access, and the plan refuses the access asked to check it", () => {
  it("keeps the copy, the device and the queue, and leaves the app online by the plan", async () => {
    const { runtime, w } = await queuedUnderOldAccess();
    const lease = w.data.get(LEASE_KEY);
    w.next.failure = planRefusal();

    await runtime.syncNow();

    expect(runtime.getSnapshot()).toMatchObject({
      bootstrapped: false,
      counts: { pending: 1, rejected: 1, sending: 0 },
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
    expect(w.erased).toEqual([]);
    expect(w.data.get(DEVICE_KEY)).toBe(uuid(701));
    expect(w.data.get(LEASE_KEY)).toBe(lease);
    expect(w.data.get(REFUSAL_KEY)).toBeDefined();
    expect(await commandsKept(runtime)).toBe(2);
  });

  it("tells the other tabs that the queue changed", async () => {
    const { runtime, w } = await queuedUnderOldAccess();
    const { posts } = w.calls;
    w.next.failure = planRefusal();

    await runtime.syncNow();

    expect(w.calls.posts).toBe(posts + 1);
  });

  it("ends the sync there: no catch-up, and no other access asked by this run or the next", async () => {
    const { runtime, w } = await queuedUnderOldAccess();
    const { issueLease, pull } = w.calls;
    w.next.failure = planRefusal();

    await runtime.syncNow();
    await runtime.syncNow();

    expect(w.calls.issueLease).toBe(issueLease + 1);
    expect(w.calls.pull).toBe(pull);
    expect(runtime.retriesQuietly()).toBe(false);
  });

  it("'Sair' whose own send meets the refusal reads the queue it kept", async () => {
    const { runtime, w } = await queuedUnderOldAccess();
    w.next.failure = planRefusal();

    const outcome = await attemptLogout(await runtime.logoutWorkspaces());

    expect(outcome).toMatchObject({
      blocked: [{ pending: 1, total: 2, unsent: "not_started" }],
      status: "blocked",
    });
    expect(w.erased).toEqual([]);
    expect(runtime.getSnapshot().reason).toBe(PLAN_REFUSED_REASON);
  });

  it.each([
    [
      "a revoked device",
      new ORPCError("CONFLICT", { data: { reason: "device_revoked" } }),
    ],
    ["an unknown device", new ORPCError("NOT_FOUND")],
  ])("still drops the copy and the device for %s", async (_name, failure) => {
    const { runtime, w } = await queuedUnderOldAccess();
    w.next.failure = failure;

    await runtime.syncNow();

    expect(w.erased).toEqual([NAMESPACE]);
    expect(w.data.get(DEVICE_KEY)).toBeUndefined();
    expect(w.data.get(LEASE_KEY)).toBeUndefined();
    expect(runtime.getSnapshot()).toMatchObject({
      phase: "unavailable",
      reason: "session_refused",
      sessionRefused: true,
    });
  });

  it("an answer that arrives after another store opened does not touch the new one", async () => {
    const { runtime, w } = await queuedUnderOldAccess();
    const { issueLease } = w.calls;
    const gate = deferred();
    w.gates.issueLease = gate.promise;
    w.next.failure = planRefusal();
    const sync = runtime.syncNow();
    await vi.waitFor(() => expect(w.calls.issueLease).toBe(issueLease + 1));
    await runtime.start("org-2");

    gate.release();
    await sync;

    expect(runtime.getSnapshot()).toMatchObject({
      phase: "ready",
      reason: null,
    });
    expect(runtime.context()?.organizationId).toBe("org-2");
    expect(runtime.sendBarrier("org-2")).toBeNull();
    expect(w.erased).toEqual([]);
  });

  it("'Sair' asked while the app opens again, with the refusal still told, leaves the stores being opened", async () => {
    const { runtime, w } = await queuedUnderOldAccess();
    w.next.failure = planRefusal();
    await runtime.syncNow();
    await runtime.stop();
    const later = w.make();
    const gate = deferred();
    w.gates.openStores = gate.promise;
    const opening = later.start(ORG);
    await vi.waitFor(() => expect(later.namespaceKey(ORG)).not.toBeNull());
    expect(later.getSnapshot().reason).toBe(PLAN_REFUSED_REASON);

    await later.inspectLogout();
    gate.release();
    await opening;

    expect(later.getSnapshot()).toMatchObject({
      phase: "ready",
      reason: null,
    });
    expect(later.context()).not.toBeNull();
  });
});
