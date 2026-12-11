import { ORPCError } from "@orpc/client";
import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoWorkerAnswerError, PLATFORM_CUT_REASON } from "../../lib/connection";
import { signOfflineLease } from "../../lib/offline-lease-token";
import { createReadGate, type ReadGate } from "../../lib/read-gate";
import { attemptLogout } from "../logout-guard";
import { MemoryOutboxStorage } from "../outbox/memory-storage";
import { Outbox } from "../outbox/outbox";
import { createOfflineProduct } from "../product-create";
import { FakeCatalogServer, FakeWriter } from "../test-support";
import {
  RECOGNIZING_SLOW_TEXT,
  recognitionState,
  recognitionText,
} from "./devices-model";
import { logoutDependencies } from "./logout-dependencies";
import {
  type DataChannel,
  DEVICE_CHECK_BACK_ONLINE_MS,
  DEVICE_CHECK_RETRY_STEPS_MS,
  forgetPlanRefusals,
  isBrowserFailure,
  type KeyValueStore,
  NoSessionForDiscardError,
  OfflineRuntime,
  type OpenedStores,
  PLAN_REFUSED_REASON,
  type RuntimeApi,
  type RuntimeDependencies,
  type RuntimeSnapshot,
  SERVER_START_FAILED_REASON,
  SESSION_RECHECK_MS,
  SessionUnreachableError,
} from "./offline-runtime";
import { MAX_TICK_MS } from "./sync-scheduler";
import { syncStatusLabel } from "./sync-status";

const key = { id: "k1", secret: "s".repeat(40) };
const userId = "user-1";
const organizationId = "org-1";
const HOUR = 3_600_000;
const WORLD_START = new Date("2026-10-14T12:00:00.000Z");
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

function memoryKeyValues(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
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

/** Everything the runtime touches, faked, with the stores surviving a "restart". */
function world(options: { leaseHours?: number } = {}) {
  const server = new FakeCatalogServer();
  const network = { online: true };
  /** Whether a queue database exists on the browser, apart from the namespaces the registry lists. */
  const disk = { failure: undefined as Error | undefined, outbox: false };
  let clock = new Date(WORLD_START);
  const calls = {
    deviceIsMine: 0,
    issueLease: 0,
    pull: 0,
    push: 0,
    registerDevice: 0,
    sessionUser: 0,
  };
  const sessionFresh: boolean[] = [];
  const labels: (string | null)[] = [];
  const expectedUsers: (string | undefined)[] = [];
  const owners = new Map<string, string>();
  /** `id` is the session row the get-session names; null is an answer without one (the start never skips the check). */
  const session: { id: string | null; signedIn: boolean; user: string } = {
    id: null,
    signedIn: true,
    user: userId,
  };
  const failures: {
    /** The server cannot say whose a device is (down, timed out). */
    deviceIsMine: boolean;
    /** What asking whose a device is throws, if anything (wins over `deviceIsMine`). */
    deviceIsMineError?: Error | undefined;
    /** What asking who is signed in throws, if anything. */
    sessionUser?: Error;
    issueLease: Error[];
    push: boolean;
    /** What the failing push throws as is (a network failure, a response that was not the Worker's). */
    pushError?: Error | undefined;
    /** The oRPC code the failing push carries (UNAUTHORIZED, FORBIDDEN...), if any. */
    pushCode?: string | undefined;
    /** The `data` the failing push carries (the domain reason), if any. */
    pushData?: Record<string, unknown> | undefined;
    /** The server answers every pushed command as rejected, with this code. */
    rejectCode?: string | undefined;
    /** What every pull throws, after `beforePullError` ran, if anything. */
    pullError?: unknown;
    /** Runs inside the pull that is about to fail (the session or the queue changes while it is on its way). */
    beforePullError?: (() => Promise<void> | void) | undefined;
  } = {
    deviceIsMine: false,
    issueLease: [],
    push: false,
  };
  /** The timers the runtime set (the one at the lease's exp), fired by hand. */
  const timers: { at: number; callback: () => void; cancelled: boolean }[] = [];
  /** Makes closing the stores wait, to catch stop/start overlapping. */
  const gates: {
    close?: Promise<void> | undefined;
    /** Makes the next lease request wait, to catch what happens meanwhile. */
    issueLease?: Promise<void> | undefined;
    /** Opening stores fails this many more times. */
    openStoresFailures?: number;
    /** Makes every pull wait for this promise. */
    pull?: Promise<void> | undefined;
    /** Makes every pull go through the tab's read gate, as the real `fetch` does (the signal frees it). */
    readGate?: ReadGate | undefined;
    /** Makes every push wait for this promise. */
    push?: Promise<void> | undefined;
  } = {};
  const keyValues = memoryKeyValues();
  const stores = new Map<string, { outbox: Outbox; writer: FakeWriter }>();
  const closed: string[] = [];
  const purged: { discardPending: boolean }[] = [];
  const wiped: string[] = [];
  // two tabs: every channel of a name hears the posts of the others, never its own
  const bus = new Map<string, Set<{ listener: () => void }>>();
  const openDataChannel = (name: string): DataChannel => {
    const mine: { listener: () => void } = { listener: () => undefined };
    const members = bus.get(name) ?? new Set();
    members.add(mine);
    bus.set(name, members);
    return {
      close: () => {
        members.delete(mine);
      },
      post: () => {
        for (const member of members) {
          if (member !== mine) {
            member.listener();
          }
        }
      },
      subscribe: (listener) => {
        mine.listener = listener;
        return () => {
          mine.listener = () => undefined;
        };
      },
    };
  };

  const issue = async (deviceId: string, org: string) => {
    const lease = await signOfflineLease(
      buildOfflineLeaseClaims({
        capabilities: ["product:create", "inventory:adjust"],
        deviceId,
        epoch: 0,
        expiresAt: new Date(
          clock.getTime() + (options.leaseHours ?? 72) * HOUR
        ),
        grantId: uuid(900),
        issuedAt: clock,
        organizationId: org,
        userId: session.user,
      }),
      key
    );
    return {
      expiresAt: new Date(
        clock.getTime() + (options.leaseHours ?? 72) * HOUR
      ).toISOString(),
      lease,
    };
  };
  // the server as a source of pulls, counting them and able to make them wait
  const countedSource = Object.create(server) as FakeCatalogServer;
  let pullSignal: AbortSignal | undefined;
  countedSource.pull = async (cursor, limit) => {
    calls.pull += 1;
    await gates.pull;
    if (failures.pullError !== undefined) {
      await failures.beforePullError?.();
      throw failures.pullError;
    }
    const release = await gates.readGate?.acquire(pullSignal);
    try {
      return await server.pull(cursor, limit);
    } finally {
      release?.();
    }
  };
  const api: RuntimeApi = {
    deviceIsMine: (deviceId) => {
      calls.deviceIsMine += 1;
      if (failures.deviceIsMineError) {
        return Promise.reject(failures.deviceIsMineError);
      }
      return failures.deviceIsMine
        ? Promise.reject(new Error("server down"))
        : Promise.resolve(owners.get(deviceId) === session.user);
    },
    issueLease: async (deviceId, org) => {
      calls.issueLease += 1;
      const failure = failures.issueLease.shift();
      const gate = gates.issueLease;
      gates.issueLease = undefined;
      await gate;
      return failure ? Promise.reject(failure) : issue(deviceId, org);
    },
    push: () => async (input) => {
      calls.push += 1;
      await gates.push;
      if (failures.pushError) {
        throw failures.pushError;
      }
      if (failures.push) {
        return Promise.reject(
          Object.assign(new Error("server down"), {
            ...(failures.pushCode === undefined
              ? {}
              : { code: failures.pushCode }),
            ...(failures.pushData === undefined
              ? {}
              : { data: failures.pushData }),
          })
        );
      }
      if (failures.rejectCode !== undefined) {
        const code = failures.rejectCode;
        return Promise.resolve({
          results: input.commands.map((command) => ({
            code,
            commandId: command.commandId,
            replayed: false,
            result: null,
            status: "rejected" as const,
          })),
        });
      }
      return server.push(input);
    },
    registerDevice: (label) => {
      calls.registerDevice += 1;
      labels.push(label);
      const id = uuid(700 + calls.registerDevice);
      owners.set(id, session.user);
      return Promise.resolve(id);
    },
    sessionUserId: (lookup) => {
      calls.sessionUser += 1;
      sessionFresh.push(lookup?.fresh === true);
      return failures.sessionUser
        ? Promise.reject(failures.sessionUser)
        : Promise.resolve(session.signedIn ? session.user : null);
    },
    signedInSession: () => {
      calls.sessionUser += 1;
      sessionFresh.push(true);
      if (failures.sessionUser) {
        return Promise.reject(failures.sessionUser);
      }
      return Promise.resolve(
        session.signedIn
          ? { sessionId: session.id, userId: session.user }
          : null
      );
    },
    source: (_organizationId, signal, expectedUserId) => {
      expectedUsers.push(expectedUserId);
      pullSignal = signal;
      return countedSource;
    },
  };
  const make = (
    deviceLabel: string | null = null,
    extra: Partial<RuntimeDependencies> = {}
  ) =>
    new OfflineRuntime({
      api,
      deviceLabel,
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
      now: () => clock,
      openDataChannel,
      openStores: (namespace, deviceId) => {
        if ((gates.openStoresFailures ?? 0) > 0) {
          gates.openStoresFailures = (gates.openStoresFailures ?? 0) - 1;
          return Promise.reject(new Error("opfs_failed"));
        }
        const existing = stores.get(namespace.key);
        const value = existing ?? {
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
        const opened: OpenedStores = {
          close: () => {
            closed.push(namespace.key);
            return gates.close;
          },
          ...value,
        };
        return Promise.resolve(opened);
      },
      outboxOnDisk: () =>
        disk.failure
          ? Promise.reject(disk.failure)
          : Promise.resolve(disk.outbox),
      purge: (_namespace, purgeOptions) => {
        purged.push(purgeOptions);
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
        wiped.push(namespace.key);
        return Promise.resolve();
      },
      ...extra,
    });
  return {
    advance: (hours: number) => {
      clock = new Date(clock.getTime() + hours * HOUR);
    },
    advanceMs: (ms: number) => {
      clock = new Date(clock.getTime() + ms);
    },
    api,
    calls,
    closed,
    disk,
    expectedUsers,
    failures,
    /** Fires every live timer that is due by the clock, as the browser would. */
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
    gates,
    keyValues,
    labels,
    liveTimers: () => timers.filter((timer) => !timer.cancelled),
    make,
    network,
    purged,
    /** The server revokes the device: it is nobody's any more. */
    revoke: (deviceId: string) => {
      owners.delete(deviceId);
    },
    server,
    session,
    sessionFresh,
    stores,
    wiped,
  };
}

/** One lock per name across runtimes, `ifAvailable` like navigator.locks. */
function sharedLock() {
  const held = new Set<string>();
  return async (name: string, task: () => Promise<void>) => {
    if (held.has(name)) {
      return false;
    }
    held.add(name);
    try {
      await task();
      return true;
    } finally {
      held.delete(name);
    }
  };
}

function deferred() {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

async function queueProduct(runtime: OfflineRuntime, name: string, n: number) {
  const context = runtime.context();
  if (!context) {
    throw new Error("not ready");
  }
  await createOfflineProduct({
    ...context,
    input: { name },
    newCommandId: () => uuid(100 + n),
    newProductId: () => uuid(200 + n),
    newVariantId: () => uuid(300 + n),
  });
  await runtime.refreshCounts();
}

describe("starting", () => {
  it("registers the device once, takes a lease, opens the stores and bootstraps", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);

    const snapshot = runtime.getSnapshot();
    expect(snapshot).toMatchObject({
      bootstrapped: true,
      online: true,
      phase: "ready",
      reason: null,
    });
    expect(snapshot.leaseExpiresAt).toBe("2026-10-17T12:00:00.000Z");
    expect(w.calls).toMatchObject({ issueLease: 1, registerDevice: 1 });
    expect(runtime.context()).toMatchObject({
      deviceId: uuid(701),
      organizationId,
    });
    // the device, the user's lease, the namespace registry and who was signed in
    expect(w.keyValues.data.size).toBe(4);
    expect(
      w.keyValues.read(`polaris.offline.lease.${userId}.${organizationId}`)
    ).not.toBeNull();
  });

  it("opens offline on a later visit from the remembered device and lease, with no network", async () => {
    const w = world();
    await w.make().start(organizationId);
    const online = { ...w.calls };

    w.network.online = false;
    const second = w.make();
    await second.start(organizationId);

    expect(second.getSnapshot()).toMatchObject({
      bootstrapped: true,
      online: false,
      phase: "ready",
    });
    expect(w.calls).toEqual(online); // nothing was asked of the server
  });

  it("reopened over a queue on disk, the first ready snapshot already counts it: the chip never says synced over waiting work", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    w.network.online = false;
    await queueProduct(first, "Camiseta", 1);
    await first.stop();

    const second = w.make();
    const ready: RuntimeSnapshot["counts"][] = [];
    second.subscribe(() => {
      const snapshot = second.getSnapshot();
      if (snapshot.phase === "ready") {
        ready.push(snapshot.counts);
      }
    });
    await second.start(organizationId);

    expect(ready.length).toBeGreaterThan(0);
    expect(ready).toEqual(
      ready.map(() => ({ pending: 1, rejected: 0, sending: 0 }))
    );
  });

  it("reopened expired over a queue on disk, the expired snapshot already counts it", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    w.network.online = false;
    await queueProduct(first, "Camiseta", 1);
    await first.stop();
    w.advance(73);

    const second = w.make();
    const expired: RuntimeSnapshot["counts"][] = [];
    second.subscribe(() => {
      const snapshot = second.getSnapshot();
      if (snapshot.phase === "expired") {
        expired.push(snapshot.counts);
      }
    });
    await second.start(organizationId);

    expect(expired.length).toBeGreaterThan(0);
    expect(expired).toEqual(
      expired.map(() => ({ pending: 1, rejected: 0, sending: 0 }))
    );
  });

  it("is unavailable, with the reason, when it cannot start without a network", async () => {
    const w = world();
    w.network.online = false;
    const nobody = w.make();
    await nobody.start(organizationId);
    expect(nobody.getSnapshot().reason).toBe("no_session_offline");

    w.keyValues.write("polaris.offline.session-user", userId);
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(runtime.getSnapshot()).toMatchObject({
      phase: "unavailable",
      reason: "no_device_offline",
    });
    expect(runtime.context()).toBeNull();

    // a device but no lease, still offline
    w.keyValues.write("polaris.offline.device", uuid(701));
    const next = w.make();
    await next.start(organizationId);
    expect(next.getSnapshot().reason).toBe("no_lease_offline");
  });

  it("renews a lease that is about to end, and keeps working on it when renewal fails", async () => {
    const w = world({ leaseHours: 72 });
    await w.make().start(organizationId);
    expect(w.calls.issueLease).toBe(1);

    w.advance(65); // 7 hours left: due for renewal
    await w.make().start(organizationId);
    expect(w.calls.issueLease).toBe(2);

    w.advance(60); // the renewed lease has 12 hours left; the next renewal fails
    w.failures.issueLease.push(new Error("server down"));
    const kept = w.make();
    await kept.start(organizationId);
    expect(kept.getSnapshot().phase).toBe("ready");
  });

  it("forgets a remembered device that belongs to someone else and registers again", async () => {
    const w = world();
    w.keyValues.write("polaris.offline.device", uuid(999)); // nobody's
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(runtime.getSnapshot().phase).toBe("ready");
    expect(w.calls.registerDevice).toBe(1);
    expect(runtime.context()?.deviceId).toBe(uuid(701));
  });

  it("a plan without offline writes is not a broken device: it is kept, not registered again, and the app stays online", async () => {
    const w = world();
    w.failures.issueLease.push(
      Object.assign(new Error("conflict"), {
        data: { reason: "entitlement_denied" },
      })
    );
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(runtime.getSnapshot()).toMatchObject({
      phase: "unavailable",
      reason: PLAN_REFUSED_REASON,
    });
    expect(w.calls.issueLease).toBe(1);
    expect(w.calls.registerDevice).toBe(1);
    expect(w.keyValues.read("polaris.offline.device")).not.toBeNull();
  });

  describe("a plan refusal remembered across page loads (every screen starts a new runtime)", () => {
    const PLAN_MEMORY = "polaris.offline.plan-refused.";
    const planRefusal = () =>
      Object.assign(new Error("conflict"), {
        data: { reason: "entitlement_denied" },
      });

    async function refusedOnce() {
      const w = world();
      w.failures.issueLease.push(planRefusal());
      const first = w.make();
      await first.start(organizationId);
      expect(w.calls.issueLease).toBe(1);
      return w;
    }

    it("the next start does not ask for the lease again and ends in the same plan refusal", async () => {
      const w = await refusedOnce();
      const next = w.make();
      await next.start(organizationId);
      expect(w.calls.issueLease).toBe(1);
      expect(next.getSnapshot()).toMatchObject({
        phase: "unavailable",
        reason: PLAN_REFUSED_REASON,
      });
    });

    it("the next start is never shown as preparing: from the first snapshot of the start on, the chip says the plan", async () => {
      const w = await refusedOnce();
      const next = w.make();
      const seen: { phase: string; text: string }[] = [];
      next.subscribe(() => {
        const snapshot = next.getSnapshot();
        seen.push({
          phase: snapshot.phase,
          text: syncStatusLabel(snapshot).text,
        });
      });
      await next.start(organizationId);
      const afterReset = seen.filter(({ phase }) => phase !== "off");
      expect(afterReset.length).toBeGreaterThan(0);
      for (const { text } of afterReset) {
        expect(text).toBe("Usar sem conexão faz parte do plano Pro.");
      }
    });

    it("asks again after the memory ends, and a granted lease clears it", async () => {
      const w = await refusedOnce();
      w.advanceMs(6 * 60_000);
      const later = w.make();
      await later.start(organizationId);
      expect(w.calls.issueLease).toBe(2);
      expect(later.getSnapshot().phase).toBe("ready");
      expect(later.getSnapshot().reason).toBeNull();
      expect(
        [...w.keyValues.data.keys()].filter((name) =>
          name.startsWith(PLAN_MEMORY)
        )
      ).toEqual([]);
    });

    it("a store that was never refused is still shown as preparing and asks for its lease", async () => {
      const w = world();
      const runtime = w.make();
      const starting: string[] = [];
      runtime.subscribe(() => {
        const snapshot = runtime.getSnapshot();
        if (snapshot.phase === "starting") {
          starting.push(syncStatusLabel(snapshot).short);
        }
      });
      await runtime.start(organizationId);
      expect(starting).toContain("Preparando");
      expect(w.calls.issueLease).toBe(1);
      expect(runtime.getSnapshot().phase).toBe("ready");
    });

    it("another store of the same person is not spared the lease", async () => {
      const w = await refusedOnce();
      const other = w.make();
      await other.start(uuid(555));
      expect(w.calls.issueLease).toBe(2);
    });

    it("offline, a remembered refusal is still the plan's, not a failure of the browser", async () => {
      const w = await refusedOnce();
      w.network.online = false;
      const next = w.make();
      await next.start(organizationId);
      expect(next.getSnapshot()).toMatchObject({
        phase: "unavailable",
        reason: PLAN_REFUSED_REASON,
      });
    });

    it("another person on the same browser is not shown the plan of the one remembered: the chip goes back to preparing and the lease is asked", async () => {
      const w = await refusedOnce();
      w.session.user = uuid(777);
      const next = w.make();
      const shorts: string[] = [];
      next.subscribe(() => {
        const snapshot = next.getSnapshot();
        if (snapshot.phase !== "off") {
          shorts.push(syncStatusLabel(snapshot).short);
        }
      });
      await next.start(organizationId);
      expect(shorts).toContain("Preparando");
      expect(w.calls.issueLease).toBe(2);
      expect(next.getSnapshot().phase).toBe("ready");
    });

    it("the payment coming back forgets every remembered refusal: the next start asks for the lease and, granted, is ready", async () => {
      const w = await refusedOnce();
      w.keyValues.write(`${PLAN_MEMORY}${uuid(901)}.${uuid(902)}`, "1");
      forgetPlanRefusals(w.keyValues);
      expect(
        [...w.keyValues.data.keys()].some((name) =>
          name.startsWith(PLAN_MEMORY)
        )
      ).toBe(false);
      const next = w.make();
      await next.start(organizationId);
      expect(w.calls.issueLease).toBe(2);
      expect(next.getSnapshot().phase).toBe("ready");
    });

    it("forgetting the lease of the store forgets the refusal with it", async () => {
      const w = await refusedOnce();
      const next = w.make();
      await next.start(organizationId);
      await next.discardClosedQueue(organizationId);
      expect(
        [...w.keyValues.data.keys()].some((name) =>
          name.startsWith(PLAN_MEMORY)
        )
      ).toBe(false);
    });
  });

  describe("issueLease at start that the server could not answer, with no usable lease", () => {
    const leaseKeyName = `polaris.offline.lease.${userId}.${organizationId}`;

    async function deviceWithoutLease() {
      const w = world();
      await w.make().start(organizationId);
      const device = w.keyValues.read("polaris.offline.device");
      w.keyValues.remove(leaseKeyName);
      return { device, w };
    }

    const serverFailureCodes = new Set([
      "BAD_GATEWAY",
      "GATEWAY_TIMEOUT",
      "INTERNAL_SERVER_ERROR",
      "SERVICE_UNAVAILABLE",
      "TIMEOUT",
    ]);

    const unanswered: [string, () => Error][] = [
      [
        "a 503 with an oRPC code",
        () =>
          Object.assign(new Error("unavailable"), {
            code: "SERVICE_UNAVAILABLE",
            status: 503,
          }),
      ],
      [
        "a 500 with an oRPC code",
        () =>
          Object.assign(new Error("boom"), {
            code: "INTERNAL_SERVER_ERROR",
            status: 500,
          }),
      ],
      [
        "a 500 with an oRPC code and a reason of its own",
        () =>
          Object.assign(new Error("boom"), {
            code: "INTERNAL_SERVER_ERROR",
            data: { reason: "lease_signing_failed" },
            status: 500,
          }),
      ],
      [
        "a 5xx with no oRPC code",
        () => Object.assign(new Error("bad gateway"), { status: 502 }),
      ],
      [
        "a 429",
        () =>
          Object.assign(new Error("slow down"), {
            code: "TOO_MANY_REQUESTS",
            status: 429,
          }),
      ],
      [
        "a 4xx outside the definite ones",
        () =>
          Object.assign(new Error("unprocessable"), {
            code: "UNPROCESSABLE_CONTENT",
            status: 422,
          }),
      ],
      ["a network failure", () => new TypeError("Failed to fetch")],
    ];

    it.each(unanswered)(
      "%s keeps the device: nothing is removed and nothing is registered again",
      async (_name, failure) => {
        const { device, w } = await deviceWithoutLease();
        const registered = w.calls.registerDevice;
        const remove = vi.spyOn(w.keyValues, "remove");
        const error = failure();
        w.failures.issueLease.push(error);

        const runtime = w.make();
        await runtime.start(organizationId);

        expect(remove).not.toHaveBeenCalledWith("polaris.offline.device");
        expect(w.calls.registerDevice).toBe(registered);
        expect(w.keyValues.read("polaris.offline.device")).toBe(device);
        expect(runtime.getSnapshot()).toMatchObject({
          bootstrapped: false,
          phase: "unavailable",
          reason: serverFailureCodes.has(
            (error as { code?: string }).code ?? ""
          )
            ? SERVER_START_FAILED_REASON
            : error.message,
        });
        expect(runtime.context()).toBeNull();
      }
    );

    it("a server that keeps failing never mints a device per opening", async () => {
      const { device, w } = await deviceWithoutLease();
      const registered = w.calls.registerDevice;
      const down = () =>
        Object.assign(new Error("unavailable"), {
          code: "SERVICE_UNAVAILABLE",
          status: 503,
        });
      w.failures.issueLease.push(down());
      await w.make().start(organizationId);
      w.failures.issueLease.push(down());
      await w.make().start(organizationId);
      w.failures.issueLease.push(down());
      await w.make().start(organizationId);
      expect(w.calls.registerDevice).toBe(registered);
      expect(w.keyValues.read("polaris.offline.device")).toBe(device);

      const back = w.make();
      await back.start(organizationId);
      expect(back.getSnapshot().phase).toBe("ready");
      expect(back.context()?.deviceId).toBe(device);
    });

    it.each([
      ["a CONFLICT with device_revoked", "CONFLICT", 409, "device_revoked"],
      ["a NOT_FOUND", "NOT_FOUND", 404, undefined],
      ["a FORBIDDEN", "FORBIDDEN", 403, undefined],
    ] as const)(
      "%s is an explicit refusal of the device: it is forgotten and another is registered",
      async (_name, code, status, reason) => {
        const { device, w } = await deviceWithoutLease();
        const registered = w.calls.registerDevice;
        const remove = vi.spyOn(w.keyValues, "remove");
        w.failures.issueLease.push(
          Object.assign(new Error("refused"), {
            code,
            data: reason ? { reason } : undefined,
            status,
          })
        );

        const runtime = w.make();
        await runtime.start(organizationId);

        expect(remove).toHaveBeenCalledWith("polaris.offline.device");
        expect(w.calls.registerDevice).toBe(registered + 1);
        expect(w.keyValues.read("polaris.offline.device")).not.toBe(device);
        expect(runtime.getSnapshot().phase).toBe("ready");
      }
    );

    it("a FORBIDDEN registers exactly one other device, never more", async () => {
      const { w } = await deviceWithoutLease();
      const registered = w.calls.registerDevice;
      w.failures.issueLease.push(
        Object.assign(new Error("refused"), { code: "FORBIDDEN", status: 403 }),
        Object.assign(new Error("refused"), { code: "FORBIDDEN", status: 403 })
      );

      const runtime = w.make();
      await runtime.start(organizationId);

      expect(w.calls.registerDevice).toBe(registered + 1);
      expect(runtime.getSnapshot().phase).toBe("unavailable");
    });

    it("a lease for somebody else forgets the device and registers exactly one other", async () => {
      const { device, w } = await deviceWithoutLease();
      const registered = w.calls.registerDevice;
      const remove = vi.spyOn(w.keyValues, "remove");
      let asked = 0;
      const runtime = w.make(null, {
        api: {
          ...w.api,
          issueLease: async (deviceId, org) => {
            asked += 1;
            if (asked > 1) {
              return w.api.issueLease(deviceId, org);
            }
            w.session.user = "somebody-else";
            try {
              return await w.api.issueLease(deviceId, org);
            } finally {
              w.session.user = userId;
            }
          },
        },
      });
      await runtime.start(organizationId);

      expect(remove).toHaveBeenCalledWith("polaris.offline.device");
      expect(w.calls.registerDevice).toBe(registered + 1);
      expect(w.keyValues.read("polaris.offline.device")).not.toBe(device);
      expect(runtime.getSnapshot().phase).toBe("ready");
    });

    const localFailures: [string, Partial<RuntimeDependencies>][] = [
      [
        "a DOMException from opening the stores",
        {
          openStores: () =>
            Promise.reject(new DOMException("quota", "QuotaExceededError")),
        },
      ],
      [
        "a DOMException from the namespace",
        {
          namespaceFor: () =>
            Promise.reject(new DOMException("blocked", "InvalidStateError")),
        },
      ],
      [
        "an Error with no oRPC code from opening the stores",
        { openStores: () => Promise.reject(new Error("opfs_failed")) },
      ],
    ];

    it.each(localFailures)(
      "%s keeps the device and the key: nothing is removed, nothing is registered, the start ends unavailable",
      async (_name, broken) => {
        const { device, w } = await deviceWithoutLease();
        const registered = w.calls.registerDevice;
        const remove = vi.spyOn(w.keyValues, "remove");

        const runtime = w.make(null, broken);
        await runtime.start(organizationId);

        expect(remove).not.toHaveBeenCalledWith("polaris.offline.device");
        expect(w.calls.registerDevice).toBe(registered);
        expect(w.keyValues.read("polaris.offline.device")).toBe(device);
        expect(runtime.getSnapshot().phase).toBe("unavailable");
        expect(runtime.context()).toBeNull();
      }
    );

    it("a lease the server issued that cannot be read keeps the device and the key: nothing is registered, the start ends unavailable", async () => {
      const { device, w } = await deviceWithoutLease();
      const registered = w.calls.registerDevice;
      const remove = vi.spyOn(w.keyValues, "remove");
      const runtime = w.make(null, {
        api: {
          ...w.api,
          issueLease: async (deviceId, org) => ({
            ...(await w.api.issueLease(deviceId, org)),
            lease: "not-a-lease",
          }),
        },
      });
      await runtime.start(organizationId);

      expect(remove).not.toHaveBeenCalledWith("polaris.offline.device");
      expect(w.calls.registerDevice).toBe(registered);
      expect(w.keyValues.read("polaris.offline.device")).toBe(device);
      expect(runtime.getSnapshot()).toMatchObject({
        phase: "unavailable",
        reason: "lease_unreadable",
      });
      expect(runtime.context()).toBeNull();
    });

    it("this person's own lease that arrives ended by a device clock ahead of its exp keeps the device: nothing is forgotten, nothing is registered, no other lease is asked", async () => {
      const { device, w } = await deviceWithoutLease();
      const registered = w.calls.registerDevice;
      const asked = w.calls.issueLease;
      const remove = vi.spyOn(w.keyValues, "remove");
      const ahead = new Date(WORLD_START.getTime() + 100 * HOUR);
      const runtime = w.make(null, { now: () => ahead });
      await runtime.start(organizationId);

      expect(remove).not.toHaveBeenCalledWith("polaris.offline.device");
      expect(w.calls.registerDevice).toBe(registered);
      expect(w.calls.issueLease).toBe(asked + 1);
      expect(w.keyValues.read("polaris.offline.device")).toBe(device);
      expect(w.keyValues.read(leaseKeyName)).toBeNull();
      expect(runtime.getSnapshot()).toMatchObject({
        phase: "unavailable",
        reason: "lease_expired_on_arrival",
      });
      expect(runtime.context()).toBeNull();
    });

    it("with this person's own cached lease already ended, a lease that also arrives ended opens the expired state: the device and the cached lease stay", async () => {
      const w = world();
      await w.make().start(organizationId);
      const device = w.keyValues.read("polaris.offline.device");
      const cached = w.keyValues.read(leaseKeyName);
      const registered = w.calls.registerDevice;
      const remove = vi.spyOn(w.keyValues, "remove");
      const ahead = new Date(WORLD_START.getTime() + 100 * HOUR);
      const runtime = w.make(null, { now: () => ahead });
      await runtime.start(organizationId);

      expect(remove).not.toHaveBeenCalledWith("polaris.offline.device");
      expect(w.calls.registerDevice).toBe(registered);
      expect(w.keyValues.read("polaris.offline.device")).toBe(device);
      expect(w.keyValues.read(leaseKeyName)).toBe(cached);
      expect(runtime.getSnapshot()).toMatchObject({
        phase: "expired",
        reason: "offline_access_expired",
      });
    });

    it("a readable lease of another user still forgets the device, even when it also reads as ended", async () => {
      const { device, w } = await deviceWithoutLease();
      const registered = w.calls.registerDevice;
      const remove = vi.spyOn(w.keyValues, "remove");
      const ahead = new Date(WORLD_START.getTime() + 100 * HOUR);
      let asked = 0;
      const runtime = w.make(null, {
        api: {
          ...w.api,
          issueLease: async (deviceId, org) => {
            asked += 1;
            w.session.user = asked === 1 ? "somebody-else" : userId;
            try {
              return await w.api.issueLease(deviceId, org);
            } finally {
              w.session.user = userId;
            }
          },
        },
        now: () => ahead,
      });
      await runtime.start(organizationId);

      expect(remove).toHaveBeenCalledWith("polaris.offline.device");
      expect(w.calls.registerDevice).toBe(registered + 1);
      expect(w.keyValues.read("polaris.offline.device")).not.toBe(device);
    });

    it("a persistent 403 of the first read keeps the device: no opening registers another", async () => {
      const w = world();
      w.failures.pullError = Object.assign(new Error("forbidden"), {
        code: "FORBIDDEN",
        status: 403,
      });
      const remove = vi.spyOn(w.keyValues, "remove");
      const first = w.make();
      await first.start(organizationId);
      const device = w.keyValues.read("polaris.offline.device");
      const registered = w.calls.registerDevice;
      expect(registered).toBe(1);
      expect(first.getSnapshot().phase).toBe("unavailable");

      const reopen = async () => {
        const runtime = w.make();
        await runtime.start(organizationId);
        expect(runtime.getSnapshot().phase).toBe("unavailable");
        expect(runtime.context()).toBeNull();
      };
      await reopen();
      await reopen();
      await reopen();

      expect(remove).not.toHaveBeenCalledWith("polaris.offline.device");
      expect(w.calls.registerDevice).toBe(registered);
      expect(w.keyValues.read("polaris.offline.device")).toBe(device);
    });
  });

  it("a plan refusal is the reason of the unavailable phase, and any other failure is not", async () => {
    const refused = world();
    refused.failures.issueLease.push(
      Object.assign(new Error("conflict"), {
        data: { reason: "entitlement_denied" },
      })
    );
    const runtime = refused.make();
    await runtime.start(organizationId);
    expect(runtime.getSnapshot()).toMatchObject({
      phase: "unavailable",
      reason: PLAN_REFUSED_REASON,
    });
    expect(syncStatusLabel(runtime.getSnapshot()).text).toBe(
      "Usar sem conexão faz parte do plano Pro."
    );
    expect(refused.calls.issueLease).toBe(1);

    const other = world();
    other.failures.issueLease.push(
      Object.assign(new Error("conflict"), {
        data: { reason: "device_revoked_elsewhere" },
      })
    );
    const second = other.make();
    await second.start(organizationId);
    expect(second.getSnapshot().reason).not.toBe(PLAN_REFUSED_REASON);
  });

  it("a failure of the server at the start is not the browser's: the runtime says so and the device screen does not blame the browser", async () => {
    const w = world();
    w.failures.issueLease.push(
      Object.assign(new Error("boom"), {
        code: "INTERNAL_SERVER_ERROR",
        status: 500,
      })
    );
    const runtime = w.make();
    await runtime.start(organizationId);
    const { phase, reason } = runtime.getSnapshot();
    expect(phase).toBe("unavailable");
    expect(reason).toBe(SERVER_START_FAILED_REASON);
    const state = recognitionState(false, phase, reason);
    expect(state).toBe("slow");
    expect(recognitionText(state, phase, reason)).toBe(RECOGNIZING_SLOW_TEXT);
  });

  it("a second user of the same browser gets their own device, lease and namespace, and the first user's work is left alone", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    await queueProduct(first, "Do primeiro usuário", 1);
    await first.stop(); // the session ended without a logout: nothing was purged

    w.session.user = "user-2";
    const second = w.make();
    await second.start(organizationId);

    expect(second.getSnapshot().phase).toBe("ready");
    expect(w.calls.registerDevice).toBe(2); // a new device, not the first user's
    expect(second.context()?.deviceId).toBe(uuid(702));
    // the second user opened their own namespace and sees none of the first one's queue
    expect(second.getSnapshot().counts.pending).toBe(0);
    const firstQueue = w.stores.get(`user-1-${organizationId}`);
    expect((await firstQueue?.outbox.snapshot())?.commands).toHaveLength(1);
    expect(w.stores.has(`user-2-${organizationId}`)).toBe(true);
  });

  it("names the open namespace by user and store for what the browser keeps about the queue, and by no other store", async () => {
    const w = world();
    const first = w.make();
    expect(first.namespaceKey(organizationId)).toBeNull();
    await first.start(organizationId);
    const firstKey = first.namespaceKey(organizationId);
    expect(firstKey).not.toBeNull();
    expect(first.namespaceKey("another-organization")).toBeNull();
    await first.stop();

    w.session.user = "user-2";
    const second = w.make();
    await second.start(organizationId);

    expect(second.namespaceKey(organizationId)).not.toBeNull();
    expect(second.namespaceKey(organizationId)).not.toBe(firstKey);
  });

  it("a second user never sees the first one's data, even when the server cannot say whose the device is", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    await queueProduct(first, "Do primeiro usuário", 1);
    await first.stop(); // the session ended without a logout: the lease and the data stay

    const registered = w.calls.registerDevice;
    w.session.user = "user-2";
    w.failures.deviceIsMine = true;
    const second = w.make();
    await second.start(organizationId);

    // the first user's device is not lent on the strength of a failed question, and nothing is opened or registered
    expect(second.getSnapshot()).toMatchObject({
      phase: "unavailable",
      reason: "device_check_unavailable",
    });
    expect(second.context()).toBeNull();
    expect(w.calls.registerDevice).toBe(registered);
    expect(w.keyValues.read("polaris.offline.device")).toBe(uuid(701));
    expect(w.stores.has(`user-1-${organizationId}`)).toBe(true);
    // the first user's lease is still theirs alone
    expect(
      JSON.parse(
        w.keyValues.read(`polaris.offline.lease.user-1.${organizationId}`) ??
          "{}"
      ).lease
    ).toBeTypeOf("string");
  });

  it("opens only the namespace of the session user, never the one a cached lease names", async () => {
    const w = world();
    await w.make().start(organizationId);
    // a lease of user-1 planted under user-2's key (a copied or tampered entry)
    w.keyValues.write(
      `polaris.offline.lease.user-2.${organizationId}`,
      w.keyValues.read(`polaris.offline.lease.${userId}.${organizationId}`) ??
        ""
    );
    w.session.user = "user-2";
    w.network.online = false;
    w.keyValues.write("polaris.offline.session-user", "user-2");
    const intruder = w.make();
    await intruder.start(organizationId);
    expect(intruder.getSnapshot().phase).toBe("unavailable");
    expect(intruder.context()).toBeNull();
    expect(w.stores.has("user-2-org-1")).toBe(false);
  });

  it("the first user keeps working offline on their own device, lease and data", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    await queueProduct(first, "Camiseta", 1);
    await first.stop();

    w.network.online = false;
    w.failures.deviceIsMine = true;
    const again = w.make();
    await again.start(organizationId);
    expect(again.getSnapshot()).toMatchObject({
      online: false,
      phase: "ready",
    });
    expect(again.getSnapshot().counts.pending).toBe(1);
    await queueProduct(again, "Calça", 2);
    expect(again.getSnapshot().counts.pending).toBe(2);

    // and with the network back but the server unable to answer about the device
    w.network.online = true;
    const online = w.make();
    await online.start(organizationId);
    expect(online.getSnapshot().phase).toBe("ready");
    expect(online.context()?.deviceId).toBe(uuid(701));
  });

  it("a 503 from device.check at start (a killed Worker, the 1102) does not hold the opening: the device and the lease stay, nothing is registered again", async () => {
    const w = world();
    const leaseKeyName = `polaris.offline.lease.${userId}.${organizationId}`;
    await w.make().start(organizationId);
    const device = w.keyValues.read("polaris.offline.device");
    const lease = w.keyValues.read(leaseKeyName);
    const registered = w.calls.registerDevice;
    const issued = w.calls.issueLease;

    w.failures.deviceIsMineError = Object.assign(new Error("unavailable"), {
      code: "SERVICE_UNAVAILABLE",
      status: 503,
    });
    const runtime = w.make();
    await runtime.start(organizationId);

    expect(runtime.getSnapshot()).toMatchObject({
      legalAcceptanceRequired: false,
      phase: "ready",
      sessionRefused: false,
    });
    expect(runtime.context()?.deviceId).toBe(uuid(701));
    expect(w.calls.registerDevice).toBe(registered);
    expect(w.calls.issueLease).toBe(issued);
    expect(w.keyValues.read("polaris.offline.device")).toBe(device);
    expect(w.keyValues.read(leaseKeyName)).toBe(lease);
    expect(w.wiped).toEqual([]);
  });

  describe("device.check that the server could not answer, with no lease that proves the device", () => {
    const leaseKeyName = `polaris.offline.lease.${userId}.${organizationId}`;

    const unanswered: [string, () => Error][] = [
      [
        "a 503",
        () =>
          Object.assign(new Error("unavailable"), {
            code: "SERVICE_UNAVAILABLE",
            status: 503,
          }),
      ],
      [
        "a 500",
        () =>
          Object.assign(new Error("boom"), {
            code: "INTERNAL_SERVER_ERROR",
            status: 500,
          }),
      ],
      ["a network failure", () => new TypeError("Failed to fetch")],
      [
        "a timeout",
        () => new DOMException("The operation timed out", "TimeoutError"),
      ],
    ];

    it.each(unanswered)(
      "%s keeps the device and the lease, registers nothing and starts unavailable",
      async (_name, failure) => {
        const w = world();
        await w.make().start(organizationId);
        const device = w.keyValues.read("polaris.offline.device");
        const registered = w.calls.registerDevice;
        const issued = w.calls.issueLease;
        w.keyValues.remove(leaseKeyName);

        w.failures.deviceIsMineError = failure();
        const runtime = w.make();
        await runtime.start(organizationId);

        expect(w.calls.registerDevice).toBe(registered);
        expect(w.calls.issueLease).toBe(issued);
        expect(w.keyValues.read("polaris.offline.device")).toBe(device);
        expect(runtime.context()).toBeNull();
        expect(runtime.getSnapshot()).toMatchObject({
          legalAcceptanceRequired: false,
          phase: "unavailable",
          reason: "device_check_unavailable",
          sessionRefused: false,
        });
        expect(w.wiped).toEqual([]);
      }
    );

    it("the next opening, with the server back, reuses the same device", async () => {
      const w = world();
      await w.make().start(organizationId);
      const device = w.keyValues.read("polaris.offline.device");
      const registered = w.calls.registerDevice;
      w.keyValues.remove(leaseKeyName);

      w.failures.deviceIsMineError = Object.assign(new Error("unavailable"), {
        code: "SERVICE_UNAVAILABLE",
        status: 503,
      });
      await w.make().start(organizationId);
      w.failures.deviceIsMineError = undefined;

      const back = w.make();
      await back.start(organizationId);
      expect(back.getSnapshot().phase).toBe("ready");
      expect(back.context()?.deviceId).toBe(device);
      expect(w.calls.registerDevice).toBe(registered);
    });

    describe("coming back by itself once the server or the network answers again", () => {
      const down = () =>
        Object.assign(new Error("unavailable"), {
          code: "SERVICE_UNAVAILABLE",
          status: 503,
        });

      async function stuckOnDeviceCheck() {
        const w = world();
        const first = w.make();
        await first.start(organizationId);
        await first.stop();
        w.keyValues.remove(leaseKeyName);
        w.failures.deviceIsMineError = down();
        const runtime = w.make();
        await runtime.start(organizationId);
        expect(runtime.getSnapshot()).toMatchObject({
          phase: "unavailable",
          reason: "device_check_unavailable",
        });
        return { runtime, w };
      }

      async function tick(
        w: ReturnType<typeof world>,
        ms: number,
        checks: number
      ) {
        w.advanceMs(ms);
        w.fireDueTimers();
        await vi.waitFor(() => expect(w.calls.deviceIsMine).toBe(checks));
        await vi.waitFor(() => expect(w.liveTimers().length).toBe(1));
      }

      it("the online event asks the device check again and, answered, the runtime is ready", async () => {
        const { runtime, w } = await stuckOnDeviceCheck();
        const registered = w.calls.registerDevice;
        const checks = w.calls.deviceIsMine;
        w.failures.deviceIsMineError = undefined;

        w.network.online = false;
        runtime.connectionChanged();
        w.network.online = true;
        runtime.connectionChanged();
        expect(w.calls.deviceIsMine).toBe(checks);

        w.advanceMs(DEVICE_CHECK_BACK_ONLINE_MS);
        w.fireDueTimers();
        await vi.waitFor(() =>
          expect(runtime.getSnapshot().phase).toBe("ready")
        );
        expect(w.calls.deviceIsMine).toBe(checks + 1);
        expect(w.calls.registerDevice).toBe(registered);
        expect(runtime.context()?.deviceId).toBe(uuid(701));
        expect(runtime.getSnapshot().reason).toBeNull();
        w.advanceMs(1_000_000);
        w.fireDueTimers();
        expect(w.calls.deviceIsMine).toBe(checks + 1);
      });

      it("the timed retry grows step by step up to a ceiling and never asks sooner", async () => {
        const { w } = await stuckOnDeviceCheck();
        const steps = [
          ...DEVICE_CHECK_RETRY_STEPS_MS,
          DEVICE_CHECK_RETRY_STEPS_MS.at(-1),
          DEVICE_CHECK_RETRY_STEPS_MS.at(-1),
        ] as number[];
        let checks = w.calls.deviceIsMine;

        for (const step of steps) {
          w.advanceMs(step - 1);
          w.fireDueTimers();
          expect(w.calls.deviceIsMine).toBe(checks);
          checks += 1;
          // biome-ignore lint/performance/noAwaitInLoops: each try follows the one before
          await tick(w, 1, checks);
        }
        expect(steps.slice(-3)).toEqual([300_000, 300_000, 300_000]);
      });

      it("the retry never registers a device, whatever the number of tries", async () => {
        const { runtime, w } = await stuckOnDeviceCheck();
        const registered = w.calls.registerDevice;
        const issued = w.calls.issueLease;
        let checks = w.calls.deviceIsMine;

        for (const step of DEVICE_CHECK_RETRY_STEPS_MS) {
          checks += 1;
          // biome-ignore lint/performance/noAwaitInLoops: each try follows the one before
          await tick(w, step, checks);
        }
        expect(w.calls.registerDevice).toBe(registered);
        expect(w.calls.issueLease).toBe(issued);
        expect(w.keyValues.read("polaris.offline.device")).toBe(uuid(701));
        expect(runtime.getSnapshot().reason).toBe("device_check_unavailable");

        w.failures.deviceIsMineError = new TypeError("Failed to fetch");
        await tick(w, 300_000, checks + 1);
        expect(w.calls.registerDevice).toBe(registered);
      });

      it("the screens keep the notice while the server is asked again: the phase goes from unavailable straight to ready", async () => {
        const { runtime, w } = await stuckOnDeviceCheck();
        const phases: string[] = [];
        runtime.subscribe(() => phases.push(runtime.getSnapshot().phase));
        w.failures.deviceIsMineError = undefined;

        w.advanceMs(DEVICE_CHECK_RETRY_STEPS_MS[0]);
        w.fireDueTimers();
        await vi.waitFor(() =>
          expect(runtime.getSnapshot().phase).toBe("ready")
        );
        expect(phases).not.toContain("starting");
        expect(phases).not.toContain("off");
      });

      it("a stop while the retry is asking leaves the runtime stopped, not opened behind it", async () => {
        const { runtime, w } = await stuckOnDeviceCheck();
        w.failures.deviceIsMineError = undefined;
        let release: () => void = () => undefined;
        w.gates.issueLease = new Promise<void>((resolve) => {
          release = resolve;
        });
        const issued = w.calls.issueLease;

        w.advanceMs(DEVICE_CHECK_RETRY_STEPS_MS[0]);
        w.fireDueTimers();
        await vi.waitFor(() => expect(w.calls.issueLease).toBe(issued + 1));
        await runtime.stop();
        release();
        await vi.waitFor(() => expect(w.liveTimers()).toHaveLength(0));

        expect(runtime.getSnapshot().phase).toBe("off");
        expect(runtime.context()).toBeNull();
      });

      it("offline, the timer asks nothing and sets the next step", async () => {
        const { runtime, w } = await stuckOnDeviceCheck();
        const checks = w.calls.deviceIsMine;
        w.network.online = false;

        w.advanceMs(DEVICE_CHECK_RETRY_STEPS_MS[0]);
        w.fireDueTimers();
        expect(w.calls.deviceIsMine).toBe(checks);
        expect(w.liveTimers()).toHaveLength(1);
        expect(runtime.getSnapshot().phase).toBe("unavailable");
      });

      it("stopping ends the retries", async () => {
        const { runtime, w } = await stuckOnDeviceCheck();
        const checks = w.calls.deviceIsMine;

        await runtime.stop();
        expect(w.liveTimers()).toHaveLength(0);
        w.advanceMs(1_000_000);
        w.fireDueTimers();
        runtime.connectionChanged();
        expect(w.calls.deviceIsMine).toBe(checks);
        expect(runtime.getSnapshot().phase).toBe("off");
      });

      it.each([
        [
          "the plan refused",
          () =>
            Object.assign(new Error("conflict"), {
              data: { reason: "entitlement_denied" },
            }),
        ],
        ["the stores that do not open", () => undefined],
      ])("%s does not reopen on its own", async (_name, failure) => {
        const w = world();
        const refusal = failure();
        if (refusal) {
          w.failures.issueLease.push(refusal);
        } else {
          w.gates.openStoresFailures = 2;
        }
        const runtime = w.make();
        await runtime.start(organizationId);
        const { reason } = runtime.getSnapshot();
        expect(runtime.getSnapshot().phase).toBe("unavailable");
        expect(reason).not.toBe("device_check_unavailable");
        const checks = w.calls.deviceIsMine;
        const issued = w.calls.issueLease;

        runtime.connectionChanged();
        w.network.online = false;
        runtime.connectionChanged();
        w.network.online = true;
        runtime.connectionChanged();
        w.advanceMs(1_000_000);
        w.fireDueTimers();

        expect(w.liveTimers()).toHaveLength(0);
        expect(w.calls.deviceIsMine).toBe(checks);
        expect(w.calls.issueLease).toBe(issued);
        expect(runtime.getSnapshot()).toMatchObject({
          phase: "unavailable",
          reason,
        });
      });

      it("a retry that finds another refusal stops there", async () => {
        const { runtime, w } = await stuckOnDeviceCheck();
        w.failures.deviceIsMineError = undefined;
        w.failures.issueLease.push(
          Object.assign(new Error("conflict"), {
            data: { reason: "entitlement_denied" },
          })
        );

        w.advanceMs(DEVICE_CHECK_RETRY_STEPS_MS[0]);
        w.fireDueTimers();
        await vi.waitFor(() =>
          expect(runtime.getSnapshot().reason).not.toBe(
            "device_check_unavailable"
          )
        );
        expect(w.liveTimers()).toHaveLength(0);
      });
    });

    it.each(["FORBIDDEN", "UNAUTHORIZED"])(
      "a definite %s answer with no lease keeps the earlier behaviour: forgets the device and registers again",
      async (code) => {
        const w = world();
        await w.make().start(organizationId);
        const registered = w.calls.registerDevice;
        w.keyValues.remove(leaseKeyName);

        w.failures.deviceIsMineError = Object.assign(new Error("refused"), {
          code,
          status: code === "FORBIDDEN" ? 403 : 401,
        });
        await w.make().start(organizationId);

        expect(w.calls.registerDevice).toBe(registered + 1);
        expect(w.keyValues.read("polaris.offline.device")).not.toBe(uuid(701));
      }
    );

    it("a device that is not this user's (the server answered) is still forgotten and registered again", async () => {
      const w = world();
      await w.make().start(organizationId);
      const registered = w.calls.registerDevice;
      w.keyValues.remove(leaseKeyName);
      w.session.user = "user-2";

      const runtime = w.make();
      await runtime.start(organizationId);

      expect(w.calls.registerDevice).toBe(registered + 1);
      expect(runtime.getSnapshot().phase).toBe("ready");
      expect(w.keyValues.read("polaris.offline.device")).not.toBe(uuid(701));
    });
  });

  it("a session that changes hands while the app is open stops the first user's runtime without touching their data", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Do primeiro usuário", 1);

    w.session.user = "user-2"; // somebody else signed in, in another tab
    w.advance(0.11); // past the window in which the last confirmation is reused
    await runtime.syncNow();

    expect(runtime.getSnapshot()).toMatchObject({
      phase: "unavailable",
      reason: "session_changed",
      sessionRefused: true,
    });
    expect(runtime.context()).toBeNull();
    expect(w.calls.push).toBe(0);
    expect(w.wiped).toEqual([]);
    const kept = w.stores.get(`${userId}-${organizationId}`);
    expect((await kept?.outbox.snapshot())?.commands).toHaveLength(1);
  });

  it("the pull names the user of the lease in use as the expected one", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    w.expectedUsers.length = 0;
    await runtime.syncNow();
    expect(w.expectedUsers).toEqual([userId]);
  });

  it.each([
    ["with an empty queue, even inside the confirmation window", false],
    ["with a command queued while the pull was on its way", true],
  ])(
    "a pull refused for another session takes the session changed path %s, keeping the queue",
    async (_name, queued) => {
      const w = world();
      const runtime = w.make();
      await runtime.start(organizationId);
      const sessionReads = w.calls.sessionUser;
      w.failures.pullError = Object.assign(new Error("forbidden"), {
        code: "FORBIDDEN",
        data: { reason: "session_changed" },
      });
      w.failures.beforePullError = async () => {
        w.session.user = "user-2"; // signed in in another window after the confirmation
        if (queued) {
          await queueProduct(runtime, "Do primeiro usuário", 1);
        }
      };
      await runtime.syncNow();

      expect(w.calls.sessionUser).toBe(sessionReads + 1); // the window skipped the read before the pull; the refusal forced one
      expect(runtime.getSnapshot()).toMatchObject({
        phase: "unavailable",
        reason: "session_changed",
        sessionRefused: true,
      });
      expect(w.keyValues.read("polaris.offline.session-user")).toBe("user-2");
      expect(w.purged).toEqual([]);
      expect(w.wiped).toEqual([]);
      const kept = w.stores.get(`${userId}-${organizationId}`);
      expect((await kept?.outbox.snapshot())?.commands).toHaveLength(
        queued ? 1 : 0
      );
    }
  );

  it("a pull refused for another session while the reading still names this user ends the sync quietly and the next one tries again", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    w.failures.pullError = Object.assign(new Error("forbidden"), {
      code: "FORBIDDEN",
      data: { reason: "session_changed" },
    });
    await runtime.syncNow();

    expect(runtime.getSnapshot()).toMatchObject({
      phase: "ready",
      reason: null,
      sessionRefused: false,
      syncing: false,
    });
    expect(w.purged).toEqual([]);
    w.failures.pullError = undefined;
    const pulls = w.calls.pull;
    await runtime.syncNow();
    expect(w.calls.pull).toBe(pulls + 1);
    expect(runtime.getSnapshot().lastSyncAt).not.toBeNull();
  });

  it("when the server answers about the session with something unusable, it never falls back to the remembered user; with no connection at all it does", async () => {
    const w = world();
    await w.make().start(organizationId);
    w.session.user = "user-2"; // the remembered user is now somebody else's

    w.failures.sessionUser = new Error("session_unavailable");
    const refused = w.make();
    await refused.start(organizationId);
    expect(refused.getSnapshot()).toMatchObject({
      phase: "unavailable",
      reason: "session_unavailable",
    });
    expect(refused.context()).toBeNull();

    w.session.user = userId; // the real session is still the remembered user's
    w.failures.sessionUser = new SessionUnreachableError();
    const lieFi = w.make();
    await lieFi.start(organizationId);
    expect(lieFi.getSnapshot().phase).toBe("ready");
    expect(lieFi.context()?.organizationId).toBe(organizationId);
  });

  it("a logout of the second user only covers their own namespaces, never the first user's queue", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    await queueProduct(first, "Do primeiro usuário", 1);
    await first.stop();

    w.session.user = "user-2";
    const second = w.make();
    await second.start(organizationId);
    const workspaces = await second.logoutWorkspaces();
    expect(workspaces).toHaveLength(1);
    expect(workspaces[0]?.label).toBe(organizationId);
  });

  it("a server that gives no answer about the session (5xx, 429, no connection) keeps a running runtime syncing and never signs anyone out", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    w.failures.sessionUser = new SessionUnreachableError("session_http_503");
    w.advance(0.11);

    await runtime.syncNow();

    expect(runtime.getSnapshot()).toMatchObject({
      phase: "ready",
      reason: null,
      sessionRefused: false,
    });
    expect(w.calls.push).toBe(1);
    expect(runtime.getSnapshot().counts.pending).toBe(0);
    expect(w.wiped).toEqual([]);
  });

  it("starts from the remembered user and the own lease when the server answers the session with 5xx, like a start with no network", async () => {
    const w = world();
    await w.make().start(organizationId);
    w.failures.sessionUser = new SessionUnreachableError("session_http_500");
    w.failures.deviceIsMine = true;
    const runtime = w.make();

    await runtime.start(organizationId);

    expect(runtime.getSnapshot().phase).toBe("ready");
    expect(runtime.context()?.organizationId).toBe(organizationId);
    expect(w.calls.registerDevice).toBe(1);
  });

  it("a session the server refuses at start drops the remembered user", async () => {
    const w = world();
    await w.make().start(organizationId);
    w.session.signedIn = false; // what a 401 or 403 becomes: no session
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(runtime.getSnapshot()).toMatchObject({
      phase: "unavailable",
      reason: "no_session",
    });
    expect(w.keyValues.read("polaris.offline.session-user")).toBeNull();
  });

  it("reuses the last confirmation of the session for the syncs that follow it, and looks again after the window or a trip offline", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(w.calls.sessionUser).toBe(1); // the start's own confirmation

    await runtime.syncNow();
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(1);

    w.advance(0.11);
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(2);
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(2);

    w.network.online = false;
    await runtime.syncNow();
    w.network.online = true;
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(3);
  });

  it("asks every confirmation of the server fresh: at the start, with a queue, within the window and past it", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(w.sessionFresh).toEqual([true]);

    w.network.online = false;
    await queueProduct(runtime, "Camiseta", 1);
    w.network.online = true;
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(2);
    expect(w.sessionFresh).toEqual([true, true]);

    w.network.online = false;
    await queueProduct(runtime, "Calça", 1);
    w.network.online = true;
    w.advance(0.02);
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(3);

    w.advance(0.11);
    await runtime.syncNow();
    expect(w.sessionFresh.every(Boolean)).toBe(true);
    expect(w.sessionFresh.length).toBe(w.calls.sessionUser);
  });

  it("a sync with nothing queued reuses the session confirmation for 6 minutes and looks again at exactly 6", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(w.calls.sessionUser).toBe(1);

    w.advanceMs(359_999);
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(1);

    w.advanceMs(1);
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(2);

    w.advanceMs(359_999);
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(2);
  });

  it("keeps the recheck window at a fixed 6 minutes, a literal that does not follow the tick", () => {
    expect(SESSION_RECHECK_MS).toBe(360_000);
  });

  it("an idle tab at the 600 s tick reads the get-session at every tick", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(w.calls.sessionUser).toBe(1);

    w.advanceMs(MAX_TICK_MS);
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(2);
    expect(w.sessionFresh.every(Boolean)).toBe(true);

    w.advanceMs(MAX_TICK_MS);
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(3);
  });

  it("the read is still fresh inside the window with something queued, after the return to the page and after the connection changed", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);

    await queueProduct(runtime, "Camiseta", 1);
    let reads = w.calls.sessionUser;
    w.advanceMs(MAX_TICK_MS);
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(reads + 1);
    reads = w.calls.sessionUser;

    w.advanceMs(1000);
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(reads);

    runtime.pageReturned();
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(reads + 1);
    reads = w.calls.sessionUser;

    w.advanceMs(1000);
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(reads);

    runtime.connectionChanged();
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(reads + 1);
    expect(w.sessionFresh.every(Boolean)).toBe(true);
  });

  it("with something queued the session is read again before the push, inside the window", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    const before = w.calls.sessionUser;

    w.advanceMs(1000);
    await runtime.syncNow();

    expect(w.calls.sessionUser).toBe(before + 1);
    expect(w.calls.push).toBe(1);
  });

  it("the return to the page and the change of the connection look at the session on the next sync, inside the window", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(w.calls.sessionUser).toBe(1);

    w.advanceMs(60_000);
    runtime.pageReturned();
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(2);

    w.advanceMs(60_000);
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(2);

    w.network.online = false;
    runtime.connectionChanged();
    w.network.online = true;
    runtime.connectionChanged();
    await runtime.syncNow();
    expect(w.calls.sessionUser).toBe(3);
  });

  it("somebody else signing in is seen by the first sync after the window, and not before it", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    w.session.user = "user-2";

    w.advanceMs(359_999);
    await runtime.syncNow();
    expect(runtime.getSnapshot().reason).not.toBe("session_changed");

    w.advanceMs(1);
    await runtime.syncNow();
    expect(runtime.getSnapshot()).toMatchObject({
      phase: "unavailable",
      reason: "session_changed",
    });
  });

  it("sweeps the leases of the old layout of every organization at the first start, and only those", async () => {
    const w = world();
    w.keyValues.write("polaris.offline.lease.org-1", "old");
    w.keyValues.write("polaris.offline.lease.org-9", "old");
    w.keyValues.write("polaris.offline.lease.user-9.org-9", "{}");
    w.keyValues.write("polaris.offline.other", "kept");

    await w.make().start(organizationId);

    expect(w.keyValues.read("polaris.offline.lease.org-1")).toBeNull();
    expect(w.keyValues.read("polaris.offline.lease.org-9")).toBeNull();
    expect(w.keyValues.read("polaris.offline.lease.user-9.org-9")).toBe("{}");
    expect(w.keyValues.read("polaris.offline.other")).toBe("kept");
  });

  it("logging out with no store open still deletes the user's data, the lease, the device and the registry", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    await first.stop();
    const runtime = w.make(); // a fresh page: nothing open, but the disk holds the copy

    const workspaces = await runtime.logoutWorkspaces();
    expect(workspaces.map((workspace) => workspace.label)).toEqual([
      organizationId,
    ]);
    const deviceId = runtime.currentDeviceId();
    expect(deviceId).not.toBeNull();
    expect(await attemptLogout(workspaces)).toEqual({ status: "ready" });

    expect(w.purged).toEqual([{ discardPending: false }]);
    // the purge keeps only the device id, for "Sair" to revoke it; the last step forgets it
    expect([...w.keyValues.data.keys()]).toEqual(["polaris.offline.device"]);
    expect(runtime.currentDeviceId()).toBe(deviceId);
    runtime.forgetDevice();
    expect(w.keyValues.data.size).toBe(0);
    expect(runtime.currentDeviceId()).toBeNull();
  });

  describe('"Sair" with the reads of the tab held (the pause of a 429, the line full)', () => {
    /** Four reads in flight and a 60 s pause: nothing goes through this gate until the (never firing) clock moves. */
    function heldGate(): ReadGate {
      const gate = createReadGate({
        now: () => 0,
        schedule: () => () => undefined,
      });
      for (let read = 0; read < 4; read += 1) {
        gate.acquire().catch(() => undefined);
      }
      gate.pause(60_000);
      return gate;
    }

    it("sends the queue and goes on, without a pull that would wait for the gate", async () => {
      const w = world();
      const runtime = w.make();
      await runtime.start(organizationId);
      await queueProduct(runtime, "Camiseta", 1);
      w.gates.readGate = heldGate();
      const pulls = w.calls.pull;

      const outcome = await attemptLogout(await runtime.logoutWorkspaces());

      expect(outcome).toEqual({ status: "ready" });
      expect(w.calls.push).toBeGreaterThan(0);
      expect(w.calls.pull).toBe(pulls);
      expect(w.purged).toEqual([{ discardPending: false }]);
    });

    it("cuts the pull of a sync already waiting for the gate, and sends what was queued after its push", async () => {
      const w = world();
      const runtime = w.make();
      await runtime.start(organizationId);
      w.gates.readGate = heldGate();
      const pulls = w.calls.pull;
      const held = runtime.syncNow();
      await vi.waitFor(() => expect(w.calls.pull).toBe(pulls + 1));
      await queueProduct(runtime, "Camiseta", 1);
      const pushes = w.calls.push;

      const outcome = await attemptLogout(await runtime.logoutWorkspaces());

      expect(outcome).toEqual({ status: "ready" });
      expect(w.calls.push).toBeGreaterThan(pushes);
      expect(w.calls.pull).toBe(pulls + 1);
      await held; // the cut run ended by itself, not as a failure
      expect(runtime.getSnapshot().reason).toBeNull();
    });
  });

  describe('the send of "Sair" and the full sync meeting each other', () => {
    it("a Sair that arrives while the sync is still pushing cuts the pull that would come next", async () => {
      const w = world();
      const runtime = w.make();
      await runtime.start(organizationId);
      await queueProduct(runtime, "Camiseta", 1);
      let release: () => void = () => undefined;
      w.gates.push = new Promise<void>((resolve) => {
        release = resolve;
      });
      const pulls = w.calls.pull;
      const full = runtime.syncNow();
      await vi.waitFor(() => expect(w.calls.push).toBeGreaterThan(0));
      const sent = runtime.workSource().sync();
      release();
      await sent;
      await full;
      expect(w.calls.pull).toBe(pulls);
    });

    it("a full sync asked for while a send-only run is on its way follows it, with the pull", async () => {
      const w = world();
      const runtime = w.make();
      await runtime.start(organizationId);
      await queueProduct(runtime, "Camiseta", 1);
      const pulls = w.calls.pull;
      const sent = runtime.workSource().sync();
      const full = runtime.syncNow();
      await sent;
      await full;
      expect(w.calls.pull).toBe(pulls + 1);
    });
  });

  it("logging out with no store open and work queued is blocked, deletes the collections and the lease, and keeps the queue", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    await queueProduct(first, "Camiseta", 1);
    await first.stop();
    const runtime = w.make();

    const outcome = await attemptLogout(await runtime.logoutWorkspaces());

    expect(outcome).toMatchObject({
      blocked: [{ reason: "offline", total: 1 }],
      status: "blocked",
    });
    expect(w.wiped).toEqual([`${userId}-${organizationId}`]);
    expect(w.purged).toEqual([]);
    expect(
      w.keyValues.read(`polaris.offline.lease.${userId}.${organizationId}`)
    ).toBeNull();
    const kept = w.stores.get(`${userId}-${organizationId}`);
    expect((await kept?.outbox.snapshot())?.commands).toHaveLength(1);
    expect(w.keyValues.read("polaris.offline.namespaces")).toContain(userId);
  });

  it("inspecting a logout tells an empty copy of the signed-in user from a copy it could not look at", async () => {
    const w = world();
    const runtime = w.make();
    expect(await runtime.inspectLogout()).toEqual({
      readable: true,
      workspaces: [],
    });

    w.network.online = false;
    expect(await w.make().inspectLogout()).toEqual({
      readable: false,
      workspaces: [],
    });
    w.network.online = true;
    w.failures.sessionUser = new SessionUnreachableError("session_http_503");
    expect(await w.make().inspectLogout()).toEqual({
      readable: false,
      workspaces: [],
    });
  });

  it("inspecting a logout does not take an empty registry for an empty browser while a queue database is on the disk", async () => {
    const w = world();
    w.disk.outbox = true;
    const runtime = w.make();
    expect(await runtime.inspectLogout()).toEqual({
      readable: false,
      workspaces: [],
    });
    const signOut = vi.fn(() => Promise.resolve());
    expect(
      await logoutDependencies(runtime, {
        leave: () => undefined,
        revoke: () => Promise.resolve({ endedCurrentSession: false }),
        signOut,
      })
    ).toBeNull();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("inspecting a logout presumes the queue databases on the disk belong to the other people in the registry, so a signed-in user with no queue can leave", async () => {
    const w = world();
    w.keyValues.write(
      "polaris.offline.namespaces",
      JSON.stringify([{ organizationId, userId: "someone-else" }])
    );
    w.disk.outbox = true;
    const runtime = w.make();
    expect(await runtime.inspectLogout()).toEqual({
      readable: true,
      workspaces: [],
    });
    const signOut = vi.fn(() => Promise.resolve());
    const dependencies = await logoutDependencies(runtime, {
      leave: () => undefined,
      revoke: () => Promise.resolve({ endedCurrentSession: false }),
      signOut,
    });
    expect(dependencies?.workspaces).toEqual([]);
    await dependencies?.signOut();
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("inspecting a logout keeps stopping when the disk cannot be read with the registry empty", async () => {
    const w = world();
    w.disk.failure = new Error("indexeddb_unavailable");
    const runtime = w.make();
    expect(await runtime.inspectLogout()).toEqual({
      readable: false,
      workspaces: [],
    });
    const signOut = vi.fn(() => Promise.resolve());
    expect(
      await logoutDependencies(runtime, {
        leave: () => undefined,
        revoke: () => Promise.resolve({ endedCurrentSession: false }),
        signOut,
      })
    ).toBeNull();
    expect(signOut).not.toHaveBeenCalled();
  });

  it.each(["{", '{"a":1}', '[{"userId":"u"}]', "[null]"])(
    "inspecting a logout does not take an unreadable registry of namespaces (%s) for an empty browser",
    async (registry) => {
      const w = world();
      w.keyValues.write("polaris.offline.namespaces", registry);
      expect(await w.make().inspectLogout()).toEqual({
        readable: false,
        workspaces: [],
      });
    }
  );

  it("logging out with no store open only reaches the namespaces of whoever is signed in, and names no one when the server answers nonsense", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    await queueProduct(first, "Do primeiro usuário", 1);
    await first.stop();
    w.session.user = "user-2";
    const second = w.make();
    await second.start(organizationId);
    await second.stop();

    const runtime = w.make();
    const workspaces = await runtime.logoutWorkspaces();
    expect(workspaces).toHaveLength(1);
    expect(await attemptLogout(workspaces)).toEqual({ status: "ready" });
    expect(w.wiped).toEqual([]);
    const kept = w.stores.get(`${userId}-${organizationId}`);
    expect((await kept?.outbox.snapshot())?.commands).toHaveLength(1);

    w.failures.sessionUser = new Error("session_unavailable");
    expect(await w.make().logoutWorkspaces()).toEqual([]);
  });

  it("logging out with no store open names no one without the server's answer, so it touches nothing: not a stale remembered user, not offline", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    await first.stop();

    w.failures.sessionUser = new SessionUnreachableError("session_http_503");
    expect(await w.make().logoutWorkspaces()).toEqual([]);
    w.failures.sessionUser = undefined as never;
    w.network.online = false;
    expect(await w.make().logoutWorkspaces()).toEqual([]);
    expect(w.wiped).toEqual([]);
    expect(w.purged).toEqual([]);
  });

  it("a session that changed hands remembers the new user, so a later logout never reaches the first user's data", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    w.session.user = "user-2";
    w.advance(0.11);
    await runtime.syncNow();
    expect(w.keyValues.read("polaris.offline.session-user")).toBe("user-2");
  });

  it("never pushes the queue on a reused session confirmation", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    w.session.user = "user-2"; // changed hands inside the window
    await runtime.syncNow();
    expect(w.calls.push).toBe(0);
    expect(runtime.getSnapshot().reason).toBe("session_changed");
  });

  it("a start that could only use the remembered user does not open the window that reuses the session confirmation", async () => {
    const w = world();
    await w.make().start(organizationId);
    w.failures.sessionUser = new SessionUnreachableError("session_http_503");
    const runtime = w.make();
    await runtime.start(organizationId);
    w.failures.sessionUser = undefined as never;
    const before = w.calls.sessionUser;

    await runtime.syncNow();

    expect(w.calls.sessionUser).toBe(before + 1);
  });

  it("with two organizations, one with queued work, the blocked logout still deletes the data of both and keeps the queue", async () => {
    const w = world();
    const first = w.make();
    await first.start("org-1");
    await queueProduct(first, "Na primeira", 1);
    await first.start("org-2");
    await first.stop();

    const outcome = await attemptLogout(await w.make().logoutWorkspaces());

    expect(outcome).toMatchObject({ status: "blocked" });
    expect(w.wiped.sort()).toEqual([`${userId}-org-1`, `${userId}-org-2`]);
    expect(w.purged).toEqual([]);
    const kept = w.stores.get(`${userId}-org-1`);
    expect((await kept?.outbox.snapshot())?.commands).toHaveLength(1);
  });

  it("is unavailable, with no data, when nobody is signed in", async () => {
    const w = world();
    await w.make().start(organizationId);
    w.session.signedIn = false;
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(runtime.getSnapshot()).toMatchObject({
      phase: "unavailable",
      reason: "no_session",
    });
    expect(runtime.context()).toBeNull();
  });

  it("sends the server a device label it accepts, or none", async () => {
    const long =
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
    expect(long.length).toBeGreaterThan(80);
    const w = world();
    await w.make(long).start(organizationId);
    const [label] = w.labels;
    expect(typeof label).toBe("string");
    expect([...(label ?? "")].length).toBeLessThanOrEqual(80);
    const none = world();
    await none.make(null).start(organizationId);
    expect(none.labels[0]).toBeNull();
  });

  it("switching organization closes the first one's stores", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await runtime.start("org-2");
    expect(w.closed).toContain(`${userId}-${organizationId}`);
    expect(runtime.context()?.organizationId).toBe("org-2");
  });
});

describe("syncing", () => {
  it("sends what was queued offline, catches up the local collections and updates the figures", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    w.network.online = false;
    await queueProduct(runtime, "Camiseta", 1);
    expect(runtime.getSnapshot().counts.pending).toBe(1);
    await runtime.syncNow();
    expect(runtime.getSnapshot().online).toBe(false);
    expect(w.server.products.size).toBe(0);

    w.network.online = true;
    await runtime.syncNow();

    expect(w.server.products.size).toBe(1);
    const snapshot = runtime.getSnapshot();
    expect(snapshot.counts).toEqual({ pending: 0, rejected: 0, sending: 0 });
    expect(snapshot.lastSyncAt).toBe("2026-10-14T12:00:00.000Z");
    expect(snapshot.reason).toBeNull();
    expect(runtime.context()?.writer.inventoryRow).toBeDefined();
  });

  it("is single-flight: concurrent calls share one run", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    const before = w.calls.push;
    await Promise.all([
      runtime.syncNow(),
      runtime.syncNow(),
      runtime.syncNow(),
    ]);
    expect(w.calls.push - before).toBe(1);
    expect(w.server.executions).toBe(1);
  });

  it("a failing server leaves the queue intact and says so; the next success clears it", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    w.failures.push = true;
    await runtime.syncNow();
    expect(runtime.getSnapshot()).toMatchObject({
      counts: { pending: 1 },
      reason: "sync_failed",
      syncing: false,
    });

    w.failures.push = false;
    await runtime.syncNow();
    expect(runtime.getSnapshot()).toMatchObject({
      counts: { pending: 0 },
      reason: null,
    });
    expect(w.server.products.size).toBe(1);
  });

  it("does nothing before it is ready", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.syncNow();
    expect(w.calls.push).toBe(0);
  });
});

describe("whether the last pull was idle (the scheduler stretches its interval only after one)", () => {
  it("is idle after an answered sync that sent and pulled nothing, not after a send or a pull with changes", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(true);

    await queueProduct(runtime, "Camiseta", 1);
    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(false);

    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(true);

    w.server.inventory.set(uuid(301), {
      productId: uuid(201),
      quantity: 5,
      updatedAt: "2026-10-14T12:30:00.000Z",
      variantId: uuid(301),
      version: 2,
    });
    w.server.changes.push({
      entityId: uuid(301),
      entityType: "inventory_balance",
      seq: w.server.changes.length + 1,
    });
    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(false);

    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(true);
  });

  it("is not idle after a sync that failed or got no answer", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(true);

    w.failures.push = true;
    await queueProduct(runtime, "Camiseta", 1);
    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(false);

    w.failures.push = false;
    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(false);

    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(true);

    w.network.online = false;
    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(false);
  });

  it("a run that only pushes leaves the verdict of the last pull alone", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(true);

    await runtime.syncNow({ pull: false });
    expect(runtime.lastPullWasIdle()).toBe(true);
  });

  it("is not idle after the sync that bootstraps a store opened offline, even with nothing to send", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    await first.stop();
    const writer = w.stores.get(`${userId}-${organizationId}`)?.writer;
    if (!writer) {
      throw new Error("no stores");
    }
    writer.meta = null;
    const flags = { proven: false };
    const runtime = w.make(null, { isOnline: () => flags.proven });
    await runtime.start(organizationId);
    expect(runtime.getSnapshot()).toMatchObject({
      bootstrapped: false,
      phase: "ready",
    });

    flags.proven = true;
    await runtime.syncNow();
    expect(runtime.getSnapshot().bootstrapped).toBe(true);
    expect(runtime.lastPullWasIdle()).toBe(false);

    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(true);
  });

  it("is not idle when the lock was held by another tab, whatever the pull before said", async () => {
    const w = world();
    const exclusive = sharedLock();
    const runtime = w.make(null, { exclusive });
    await runtime.start(organizationId);
    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(true);

    const other = w.make(null, { exclusive });
    await other.start(organizationId);
    const gate = deferred();
    w.gates.push = gate.promise;
    await queueProduct(other, "Camiseta", 1);
    const running = other.syncNow();
    await vi.waitFor(() => expect(w.calls.push).toBe(1));

    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(false);

    gate.release();
    await running;
    await runtime.syncNow();
    expect(runtime.lastPullWasIdle()).toBe(true);
  });
});

describe("whether the copy is fresh (the scheduler skips the sync of a page load by it)", () => {
  // the pull stamps the copy with the browser's clock: these runtimes read the same one, at the world's time
  const start = new Date("2026-10-14T12:00:00.000Z");
  let elapsed = 0;
  beforeEach(() => {
    elapsed = 0;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const now = () => new Date(start.getTime() + elapsed);
  function freshWorld() {
    const w = world();
    const runtime = w.make(null, { now });
    const offset = {
      set ms(value: number) {
        elapsed = value;
        vi.setSystemTime(start.getTime() + value);
      },
    };
    return { offset, runtime, w };
  }

  it("is fresh right after a pull, and no longer a tick later", async () => {
    const { offset, runtime } = freshWorld();
    await runtime.start(organizationId);
    // the first load's snapshot is old by now; the pull below stamps the copy again
    offset.ms = 50_000;
    expect(await runtime.isFresh(10_000)).toBe(false);
    await runtime.syncNow();

    offset.ms = 100_000;
    expect(await runtime.isFresh(60_000)).toBe(true);
    offset.ms = 110_001;
    expect(await runtime.isFresh(60_000)).toBe(false);
  });

  it("is not fresh with something waiting to be sent", async () => {
    const { runtime } = freshWorld();
    await runtime.start(organizationId);
    await runtime.syncNow();
    await queueProduct(runtime, "Camiseta", 1);

    expect(await runtime.isFresh(60_000)).toBe(false);
  });

  it("is not fresh before it is ready, nor after a failed sync with nothing queued", async () => {
    const { runtime, w } = freshWorld();
    expect(await runtime.isFresh(60_000)).toBe(false);

    await runtime.start(organizationId);
    expect(await runtime.isFresh(60_000)).toBe(true);
    // the pull fails on the server: the copy is as recent as the first load's, but the sync did not go through
    const failing = Promise.reject(new Error("pull_failed"));
    failing.catch(() => undefined);
    w.gates.pull = failing;
    await runtime.syncNow();
    w.gates.pull = undefined;

    expect(runtime.getSnapshot()).toMatchObject({
      counts: { pending: 0, sending: 0 },
      reason: "sync_failed",
    });
    expect(await runtime.isFresh(60_000)).toBe(false);
  });

  it("a pull by the other tab makes this one fresh: the copy is shared", async () => {
    const w = world();
    const first = w.make(null, { now });
    const second = w.make(null, { now });
    await first.start(organizationId);
    await second.start(organizationId);
    await first.syncNow();

    expect(await second.isFresh(60_000)).toBe(true);
  });
});

describe("what the rest of the app plugs into", () => {
  it("the work source reads the queue and refuses to send without a network", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    const source = runtime.workSource();
    expect(await source.read()).toEqual({
      pending: 1,
      rejected: 0,
      sending: 0,
    });

    w.network.online = false;
    await expect(source.sync()).rejects.toThrow("offline");
    w.network.online = true;
    await source.sync();
    expect(await source.read()).toEqual({
      pending: 0,
      rejected: 0,
      sending: 0,
    });
  });

  it("the work source refuses to read a queue it has no store for, and never says it is empty", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    await queueProduct(first, "Camiseta", 1);
    await first.stop();

    // not started: the queue of the device is there, but this runtime has nothing open to read it
    const runtime = w.make();
    await expect(runtime.workSource().read()).rejects.toThrow("queue_unread");
    // stopped after reading it once: what the snapshot kept is not the queue now
    await runtime.start(organizationId);
    const source = runtime.workSource();
    expect(await source.read()).toMatchObject({ pending: 1 });
    await runtime.stop();
    await expect(source.read()).rejects.toThrow("queue_unread");
  });

  it("the work source refuses the figures of a read the organization changed under", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    const reading = runtime.workSource().read();
    const stopping = runtime.stop();
    await expect(reading).rejects.toThrow("queue_unread");
    await stopping;
  });

  it("the work source reports a failed sync as a failure", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    w.failures.push = true;
    await expect(runtime.workSource().sync()).rejects.toThrow("sync_failed");
  });

  it("logging out with an empty queue purges the namespace and forgets the device and lease", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    const workspace = runtime.logoutWorkspace();
    expect(workspace).not.toBeNull();
    if (!workspace) {
      return;
    }
    const deviceId = runtime.currentDeviceId();
    expect(deviceId).not.toBeNull();
    expect(await attemptLogout([workspace])).toEqual({ status: "ready" });
    expect(w.purged).toEqual([{ discardPending: false }]);
    // the lease and the remembered user go with the purge; the device id waits for the revocation
    expect([...w.keyValues.data.keys()]).toEqual(["polaris.offline.device"]);
    expect(runtime.currentDeviceId()).toBe(deviceId);
    expect(runtime.getSnapshot().phase).toBe("off");
    expect(runtime.context()).toBeNull();
    runtime.forgetDevice();
    expect(w.keyValues.data.size).toBe(0);
    expect(runtime.currentDeviceId()).toBeNull();
  });

  it("logging out is blocked, and nothing is purged, while work is queued and the network is down", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    w.network.online = false;
    const workspace = runtime.logoutWorkspace();
    if (!workspace) {
      throw new Error("no workspace");
    }
    expect(await attemptLogout([workspace])).toMatchObject({
      blocked: [{ reason: "offline", total: 1 }],
      status: "blocked",
    });
    expect(w.purged).toEqual([]);
    expect(w.keyValues.data.size).toBe(4);
  });

  it("logging out also covers the other organizations this browser holds, and purges them all", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start("org-1");
    await runtime.start("org-2"); // the person switched organization
    const workspaces = await runtime.logoutWorkspaces();
    expect(workspaces.map((workspace) => workspace.label)).toEqual([
      "org-2",
      "org-1 (outra loja)",
    ]);
    expect(await attemptLogout(workspaces)).toEqual({ status: "ready" });
    expect(w.purged).toHaveLength(2);
    // leases and registry are gone; the device goes at the last step of "Sair"
    expect([...w.keyValues.data.keys()]).toEqual(["polaris.offline.device"]);
    runtime.forgetDevice();
    expect(w.keyValues.data.size).toBe(0);
  });

  it("work queued in another organization blocks the logout, purges nothing and releases what was opened", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start("org-1");
    await queueProduct(runtime, "Na outra loja", 1);
    await runtime.start("org-2");
    const workspaces = await runtime.logoutWorkspaces();

    const outcome = await attemptLogout(workspaces);

    expect(outcome).toMatchObject({ status: "blocked" });
    if (outcome.status === "blocked") {
      expect(outcome.blocked.map((item) => item.label)).toEqual([
        "org-1 (outra loja)",
      ]);
    }
    expect(w.purged).toEqual([]);
    expect(
      w.closed.filter((name) => name === `${userId}-org-1`).length
    ).toBeGreaterThanOrEqual(2);
  });

  it("notifies subscribers as the figures change", async () => {
    const w = world();
    const runtime = w.make();
    const listener = vi.fn();
    runtime.subscribe(listener);
    await runtime.start(organizationId);
    expect(listener).toHaveBeenCalled();
  });
});

describe("discarding the queue of a closed store", () => {
  const dropsStores = (w: ReturnType<typeof world>) => ({
    purge: (
      namespace: { key: string },
      options: { discardPending: boolean }
    ) => {
      w.purged.push(options);
      w.stores.delete(namespace.key);
      return Promise.resolve();
    },
  });

  async function twoStoresQueued(w: ReturnType<typeof world>) {
    const runtime = w.make();
    await runtime.start("org-1");
    await queueProduct(runtime, "Da loja encerrada", 1);
    await runtime.start("org-2");
    await queueProduct(runtime, "Da outra loja", 2);
    await runtime.stop();
  }

  it("throws away only that store's queue: the other store's queue, the device and the remembered user stay", async () => {
    const w = world();
    await twoStoresQueued(w);
    const deviceBefore = w.keyValues.read("polaris.offline.device");
    const idle = w.make(null, dropsStores(w));

    await idle.discardClosedQueue("org-1");

    expect(w.purged).toEqual([{ discardPending: true }]);
    expect(w.stores.has(`${userId}-org-1`)).toBe(false);
    const other = w.stores.get(`${userId}-org-2`);
    expect((await other?.outbox.snapshot())?.commands).toHaveLength(1);
    expect(w.keyValues.read("polaris.offline.namespaces")).not.toContain(
      "org-1"
    );
    expect(w.keyValues.read("polaris.offline.namespaces")).toContain("org-2");
    expect(w.keyValues.read("polaris.offline.device")).toBe(deviceBefore);
    expect(w.keyValues.read("polaris.offline.session-user")).toBe(userId);
    expect(
      w.keyValues.read(`polaris.offline.lease.${userId}.org-1`)
    ).toBeNull();
    expect(
      w.keyValues.read(`polaris.offline.lease.${userId}.org-2`)
    ).not.toBeNull();
    const workspaces = await w.make().logoutWorkspaces();
    expect(workspaces.map((workspace) => workspace.label)).toEqual(["org-2"]);
    await Promise.all(workspaces.map((workspace) => workspace.release?.()));
  });

  it("only the signed-in user's namespace of that store: another person's queue of the same store stays", async () => {
    const w = world();
    const first = w.make();
    await first.start("org-1");
    await queueProduct(first, "Da primeira pessoa", 1);
    await first.stop();
    w.session.user = "user-2";
    const second = w.make();
    await second.start("org-1");
    await queueProduct(second, "Da segunda pessoa", 2);
    await second.stop();

    await w.make(null, dropsStores(w)).discardClosedQueue("org-1");

    expect(w.stores.has("user-2-org-1")).toBe(false);
    expect(
      (await w.stores.get(`${userId}-org-1`)?.outbox.snapshot())?.commands
    ).toHaveLength(1);
  });

  it("with the store open in this runtime, closes it first and leaves the runtime off", async () => {
    const w = world();
    const runtime = w.make(null, dropsStores(w));
    await runtime.start("org-1");
    await queueProduct(runtime, "Aberta", 1);

    await runtime.discardClosedQueue("org-1");

    expect(w.closed).toContain(`${userId}-org-1`);
    expect(w.purged).toEqual([{ discardPending: true }]);
    expect(runtime.getSnapshot().phase).toBe("off");
    expect(runtime.getSnapshot().counts).toEqual({
      pending: 0,
      rejected: 0,
      sending: 0,
    });
  });

  it("without the server naming who is signed in, discards nothing", async () => {
    const w = world();
    await twoStoresQueued(w);
    w.network.online = false;

    await expect(
      w.make(null, dropsStores(w)).discardClosedQueue("org-1")
    ).rejects.toBeInstanceOf(NoSessionForDiscardError);

    expect(w.purged).toEqual([]);
    expect(w.stores.has(`${userId}-org-1`)).toBe(true);
  });

  it("a failed purge leaves the store remembered, so the disk can be read again", async () => {
    const w = world();
    await twoStoresQueued(w);
    const idle = w.make(null, {
      purge: () => Promise.reject(new Error("storage_failed")),
    });

    await expect(idle.discardClosedQueue("org-1")).rejects.toThrow(
      "storage_failed"
    );

    expect(w.keyValues.read("polaris.offline.namespaces")).toContain("org-1");
    expect(
      (await w.stores.get(`${userId}-org-1`)?.outbox.snapshot())?.commands
    ).toHaveLength(1);
  });
});

describe("the data version the screens read by", () => {
  it("goes up when the stores open, when a screen wrote, and after every sync (even a failed one)", async () => {
    const w = world();
    const runtime = w.make();
    expect(runtime.getSnapshot().dataVersion).toBe(0);
    await runtime.start(organizationId);
    const opened = runtime.getSnapshot().dataVersion;
    expect(opened).toBeGreaterThan(0);

    runtime.localDataChanged();
    const written = runtime.getSnapshot().dataVersion;
    expect(written).toBe(opened + 1);

    await runtime.syncNow();
    const synced = runtime.getSnapshot().dataVersion;
    expect(synced).toBeGreaterThan(written);

    w.failures.push = true;
    await queueProduct(runtime, "Camiseta", 1);
    await runtime.syncNow();
    expect(runtime.getSnapshot().reason).toBe("sync_failed");
    expect(runtime.getSnapshot().dataVersion).toBeGreaterThan(synced);
  });

  it("exposes every row of a collection to the screens", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    await queueProduct(runtime, "Calça", 2);
    const rows = await runtime.context()?.writer.rows("products");
    expect(rows?.map((row) => row.name).sort()).toEqual(["Calça", "Camiseta"]);
  });
});

describe("two tabs of the same namespace", () => {
  it("a change in one makes the other read again, and the news does not echo back", async () => {
    const w = world();
    const first = w.make();
    const second = w.make();
    await first.start(organizationId);
    await second.start(organizationId);
    const before = second.getSnapshot().dataVersion;
    const firstBefore = first.getSnapshot().dataVersion;

    first.localDataChanged();

    expect(first.getSnapshot().dataVersion).toBe(firstBefore + 1);
    expect(second.getSnapshot().dataVersion).toBe(before + 1);
    // the second tab heard it but did not announce it again
    expect(first.getSnapshot().dataVersion).toBe(firstBefore + 1);
  });

  it("a tab that closed its stores no longer hears the others", async () => {
    const w = world();
    const first = w.make();
    const second = w.make();
    await first.start(organizationId);
    await second.start(organizationId);
    await second.stop();
    const before = second.getSnapshot().dataVersion;
    first.localDataChanged();
    expect(second.getSnapshot().dataVersion).toBe(before);
  });
});

describe("switching organization", () => {
  it("a stop that was still closing the old stores does not undo the organization opened after it", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    let release: () => void = () => undefined;
    w.gates.close = new Promise<void>((resolve) => {
      release = resolve;
    });
    // the cleanup of the old organization is not awaited; the new one starts at once
    const stopping = runtime.stop();
    await runtime.start("org-2");
    w.gates.close = undefined;
    release();
    await stopping;

    expect(runtime.getSnapshot().phase).toBe("ready");
    expect(runtime.context()?.organizationId).toBe("org-2");
  });
});

describe("a session the server refuses", () => {
  it("is flagged only when the server says not signed in or not allowed, and clears with a sync that works", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);

    w.failures.push = true;
    await runtime.syncNow();
    expect(runtime.getSnapshot()).toMatchObject({
      reason: "sync_failed",
      sessionRefused: false,
    });

    for (const code of ["UNAUTHORIZED", "FORBIDDEN"]) {
      const refused = world();
      const other = refused.make();
      // biome-ignore lint/performance/noAwaitInLoops: each code is tried on its own world
      await other.start(organizationId);
      refused.failures.push = true;
      refused.failures.pushCode = code;
      await queueProduct(other, "Camiseta", 1);
      await other.syncNow();
      expect(other.getSnapshot().sessionRefused).toBe(true);
    }

    // starting again (the app reads the organizations again and restarts) works once the session does
    w.failures.push = false;
    await runtime.stop();
    await runtime.start(organizationId);
    await runtime.syncNow();
    expect(runtime.getSnapshot()).toMatchObject({
      phase: "ready",
      reason: null,
      sessionRefused: false,
    });
  });

  it("a refused session forgets the lease and the session user and deletes the local collections, but keeps the work that was queued", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    w.failures.push = true;
    w.failures.pushCode = "UNAUTHORIZED";
    await runtime.syncNow();

    expect(w.wiped).toEqual([`${userId}-${organizationId}`]);
    expect(w.purged).toEqual([]); // the queue is not thrown away with the session
    expect(
      w.keyValues.read(`polaris.offline.lease.${userId}.${organizationId}`)
    ).toBeNull();
    expect(w.keyValues.read("polaris.offline.session-user")).toBeNull();
    expect(runtime.context()).toBeNull();
    expect(runtime.getSnapshot()).toMatchObject({
      bootstrapped: false,
      phase: "unavailable",
      sessionRefused: true,
    });
    const kept = w.stores.get(`${userId}-${organizationId}`);
    expect((await kept?.outbox.snapshot())?.commands).toHaveLength(1);
    expect(w.keyValues.read("polaris.offline.namespaces")).toContain(userId);
  });

  it("a session the server ended (told by a screen, not found while sending) goes the same way as a refused one: lease and collections go now, the queue stays, and a second call does nothing", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    await queueProduct(runtime, "Calça", 2);

    await runtime.dropSessionCopy();
    await runtime.dropSessionCopy();

    expect(w.wiped).toEqual([`${userId}-${organizationId}`]);
    expect(w.purged).toEqual([]);
    expect(
      w.keyValues.read(`polaris.offline.lease.${userId}.${organizationId}`)
    ).toBeNull();
    expect(runtime.context()).toBeNull();
    expect(runtime.getSnapshot()).toMatchObject({
      phase: "unavailable",
      sessionRefused: true,
    });
    const kept = w.stores.get(`${userId}-${organizationId}`);
    expect((await kept?.outbox.snapshot())?.commands).toHaveLength(2);
  });

  it("a refused session with nothing queued deletes the whole namespace", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    w.advance(73); // the lease ended, so the sync has to ask for a new one
    w.failures.issueLease.push(
      Object.assign(new Error("forbidden"), { code: "FORBIDDEN" })
    );
    await runtime.syncNow();

    expect(runtime.getSnapshot().sessionRefused).toBe(true);
    expect(w.purged).toEqual([{ discardPending: false }]);
    expect(w.wiped).toEqual([]);
    expect(w.keyValues.read("polaris.offline.namespaces")).toBeNull();
  });

  it("a command the server refuses as authorization_revoked ends the lease, the device and the collections once, and keeps the refused work to show", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    w.failures.rejectCode = "authorization_revoked";
    await runtime.syncNow();

    expect(w.wiped).toEqual([`${userId}-${organizationId}`]);
    expect(
      w.keyValues.read(`polaris.offline.lease.${userId}.${organizationId}`)
    ).toBeNull();
    expect(w.keyValues.read("polaris.offline.device")).toBeNull();
    expect(runtime.context()).toBeNull();
    expect(runtime.getSnapshot().sessionRefused).toBe(true);

    // the app starts again with the same refused command in the queue: that is not a new refusal
    w.failures.rejectCode = undefined;
    const again = w.make();
    await again.start(organizationId);
    await again.syncNow();
    expect(again.getSnapshot().phase).toBe("ready");
    expect(again.getSnapshot().counts.rejected).toBe(1);
    expect(w.wiped).toHaveLength(1);
  });

  describe("a command refused as authorization_revoked under a lease older than the one of the sync", () => {
    const leaseKeyOf = `polaris.offline.lease.${userId}.${organizationId}`;

    /** The command is queued under the first lease; the app starts again and works under a new one. */
    async function refusedUnderOldLease() {
      const w = world();
      const first = w.make();
      await first.start(organizationId);
      await queueProduct(first, "Camiseta", 1);
      const oldLease = w.keyValues.read(leaseKeyOf);
      await first.stop();
      w.advance(1);
      w.keyValues.remove(leaseKeyOf); // what a closure and its undo leave: no usable lease cached
      const runtime = w.make();
      await runtime.start(organizationId);
      expect(w.keyValues.read(leaseKeyOf)).not.toBe(oldLease);
      return { runtime, w };
    }

    async function commandIdOf(w: ReturnType<typeof world>) {
      const stored = w.stores.get(`${userId}-${organizationId}`);
      return (await stored?.outbox.snapshot())?.commands[0]?.commandId ?? "";
    }

    async function sendAgain(
      w: ReturnType<typeof world>,
      runtime: OfflineRuntime
    ) {
      const stored = w.stores.get(`${userId}-${organizationId}`);
      await stored?.outbox.retry(await commandIdOf(w));
      await runtime.syncNow();
    }

    it("the lease of the command is the lease of the sync: the lease that died is the current one, so the copy and the device go with no new lease asked", async () => {
      const w = world();
      const runtime = w.make();
      await runtime.start(organizationId);
      await queueProduct(runtime, "Camiseta", 1);
      const issued = w.calls.issueLease;
      w.failures.rejectCode = "authorization_revoked";
      await runtime.syncNow();

      expect(w.calls.issueLease).toBe(issued);
      expect(w.wiped).toEqual([`${userId}-${organizationId}`]);
      expect(w.keyValues.read("polaris.offline.device")).toBeNull();
      expect(runtime.getSnapshot().sessionRefused).toBe(true);
    });

    it("a different lease and the server issuing a new one for the device: the copy and the device stay and the pull goes on", async () => {
      const { runtime, w } = await refusedUnderOldLease();
      const issued = w.calls.issueLease;
      const pulls = w.calls.pull;
      w.failures.rejectCode = "authorization_revoked";
      await runtime.syncNow();

      expect(w.calls.issueLease).toBe(issued + 1);
      expect(w.wiped).toEqual([]);
      expect(w.keyValues.read("polaris.offline.device")).not.toBeNull();
      expect(w.calls.pull).toBe(pulls + 1);
      expect(runtime.context()).not.toBeNull();
      expect(runtime.getSnapshot()).toMatchObject({
        phase: "ready",
        reason: null,
        sessionRefused: false,
      });
      expect(runtime.getSnapshot().counts.rejected).toBe(1);
      expect(w.keyValues.read(leaseKeyOf)).not.toBeNull();
    });

    it("a different lease and the server refusing the device: the copy and the device go, as for the lease that died", async () => {
      const { runtime, w } = await refusedUnderOldLease();
      w.failures.issueLease.push(
        Object.assign(new Error("device_revoked"), { code: "CONFLICT" })
      );
      w.failures.rejectCode = "authorization_revoked";
      await runtime.syncNow();

      expect(w.wiped).toEqual([`${userId}-${organizationId}`]);
      expect(w.keyValues.read("polaris.offline.device")).toBeNull();
      expect(w.keyValues.read(leaseKeyOf)).toBeNull();
      expect(runtime.context()).toBeNull();
      expect(runtime.getSnapshot().sessionRefused).toBe(true);
    });

    it("a different lease and no answer to the new lease: the copy stays, no failure is told, and the next refusal asks again", async () => {
      const { runtime, w } = await refusedUnderOldLease();
      const issued = w.calls.issueLease;
      const pulls = w.calls.pull;
      w.failures.issueLease.push(new TypeError("Failed to fetch"));
      w.failures.rejectCode = "authorization_revoked";
      await runtime.syncNow();

      expect(w.wiped).toEqual([]);
      expect(w.calls.pull).toBe(pulls);
      expect(runtime.context()).not.toBeNull();
      expect(runtime.getSnapshot()).toMatchObject({
        phase: "ready",
        reason: null,
        sessionRefused: false,
      });

      await sendAgain(w, runtime);
      expect(w.calls.issueLease).toBe(issued + 2);
      expect(w.wiped).toEqual([]);
      expect(w.calls.pull).toBe(pulls + 1);
    });

    it("a different lease and a refusal that is not about the device (a bad request): nothing is dropped, the sync fails and says so", async () => {
      const { runtime, w } = await refusedUnderOldLease();
      const pulls = w.calls.pull;
      w.failures.issueLease.push(
        Object.assign(new Error("bad_request"), { code: "BAD_REQUEST" })
      );
      w.failures.rejectCode = "authorization_revoked";
      await runtime.syncNow();

      expect(w.wiped).toEqual([]);
      expect(w.keyValues.read("polaris.offline.device")).not.toBeNull();
      expect(w.calls.pull).toBe(pulls);
      expect(runtime.getSnapshot()).toMatchObject({
        phase: "ready",
        reason: "sync_failed",
        sessionRefused: false,
      });
    });

    it("a different lease and the server refusing the account (forbidden): the copy goes as for a refused session", async () => {
      const { runtime, w } = await refusedUnderOldLease();
      w.failures.issueLease.push(
        Object.assign(new Error("forbidden"), { code: "FORBIDDEN" })
      );
      w.failures.rejectCode = "authorization_revoked";
      await runtime.syncNow();

      expect(w.wiped).toEqual([`${userId}-${organizationId}`]);
      expect(runtime.context()).toBeNull();
      expect(runtime.getSnapshot().sessionRefused).toBe(true);
    });

    it("a different lease while another organization opens during the push: no lease is asked for the new organization and its copy is untouched", async () => {
      const { runtime, w } = await refusedUnderOldLease();
      const issued = w.calls.issueLease;
      const pushes = w.calls.push;
      let release: () => void = () => undefined;
      w.gates.push = new Promise<void>((resolve) => {
        release = resolve;
      });
      w.failures.rejectCode = "authorization_revoked";
      const sync = runtime.syncNow();
      await vi.waitFor(() => expect(w.calls.push).toBe(pushes + 1));
      await runtime.start("org-2");
      const afterStart = w.calls.issueLease;
      release();
      await sync;

      expect(afterStart).toBe(issued + 1); // org-2's own lease
      expect(w.calls.issueLease).toBe(afterStart);
      expect(w.wiped).toEqual([]);
      expect(runtime.context()?.organizationId).toBe("org-2");
      expect(runtime.getSnapshot()).toMatchObject({
        phase: "ready",
        reason: null,
        sessionRefused: false,
      });
    });

    it("a lease issued for the command is only the proof while it stands: once the lease changes, the next refusal asks again", async () => {
      const { runtime, w } = await refusedUnderOldLease();
      const issued = w.calls.issueLease;
      w.failures.rejectCode = "authorization_revoked";
      await runtime.syncNow();
      expect(w.calls.issueLease).toBe(issued + 1);

      w.advance(65); // 7 hours left: the next sync renews the lease
      await sendAgain(w, runtime);

      expect(w.calls.issueLease).toBe(issued + 3); // the renewal and the new proof
      expect(w.wiped).toEqual([]);
    });

    it("a different lease asks the server once per command: the same command refused again does not issue another grant", async () => {
      const { runtime, w } = await refusedUnderOldLease();
      const issued = w.calls.issueLease;
      w.failures.rejectCode = "authorization_revoked";
      await runtime.syncNow();
      expect(w.calls.issueLease).toBe(issued + 1);

      await sendAgain(w, runtime);
      await sendAgain(w, runtime);

      expect(w.calls.issueLease).toBe(issued + 1);
      expect(w.wiped).toEqual([]);
      expect(runtime.getSnapshot().counts.rejected).toBe(1);
    });
  });

  it("a late refusal from an old run does not touch the organization opened after it", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    w.failures.push = true;
    w.failures.pushCode = "UNAUTHORIZED";
    const sync = runtime.syncNow();
    await runtime.start("org-2"); // stops org-1 while its push is still on the way
    await sync;
    expect(w.wiped).toEqual([]);
    expect(runtime.getSnapshot()).toMatchObject({
      phase: "ready",
      sessionRefused: false,
    });
    expect(runtime.context()?.organizationId).toBe("org-2");
  });

  it("a different refusal keeps the data: only authorization ends it", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    w.failures.rejectCode = "sku_conflict";
    await runtime.syncNow();

    expect(w.purged).toEqual([]);
    expect(runtime.getSnapshot().phase).toBe("ready");
    expect(runtime.getSnapshot().counts.rejected).toBe(1);
  });

  it("stopping forgets the last figures of the organization that was open", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await runtime.syncNow();
    expect(runtime.getSnapshot().lastSyncAt).not.toBeNull();
    await runtime.stop();
    expect(runtime.getSnapshot()).toMatchObject({
      lastSyncAt: null,
      leaseExpiresAt: null,
    });
  });
});

describe("the offline access that expired (emenda do ADR 0047)", () => {
  const leaseKeyOf = `polaris.offline.lease.${userId}.${organizationId}`;

  /** Online once (device and lease), then offline with one product queued. */
  async function queuedOffline() {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    w.network.online = false;
    await queueProduct(runtime, "Camiseta", 1);
    return { runtime, w };
  }

  async function queuedCommands(w: ReturnType<typeof world>) {
    const stored = w.stores.get(`${userId}-${organizationId}`);
    return (await stored?.outbox.snapshot())?.commands ?? [];
  }

  it("opening with no network and the own lease past its exp: expired, no copy, no new work, the queue counted and intact, and nothing forgotten", async () => {
    const { runtime: first, w } = await queuedOffline();
    const before = await queuedCommands(w);
    await first.stop();
    const asked = { ...w.calls };

    w.advance(73);
    const runtime = w.make();
    await runtime.start(organizationId);

    expect(runtime.getSnapshot()).toMatchObject({
      bootstrapped: false,
      counts: { pending: 1 },
      leaseExpiresAt: "2026-10-17T12:00:00.000Z",
      online: false,
      phase: "expired",
      reason: "offline_access_expired",
      sessionRefused: false,
    });
    expect(runtime.context()).toBeNull();
    expect(await queuedCommands(w)).toEqual(before);
    // only time ran out: the device, the lease, the remembered user and the copy stay
    expect(w.keyValues.read("polaris.offline.device")).toBe(uuid(701));
    expect(w.keyValues.read(leaseKeyOf)).not.toBeNull();
    expect(w.keyValues.read("polaris.offline.session-user")).toBe(userId);
    expect(w.wiped).toEqual([]);
    expect(w.purged).toEqual([]);
    expect(w.calls).toEqual(asked);
  });

  it("without a network, a sync tries nothing (no loop) and keeps the state", async () => {
    const { runtime: first, w } = await queuedOffline();
    await first.stop();
    w.advance(73);
    const runtime = w.make();
    await runtime.start(organizationId);
    const asked = { ...w.calls };

    await runtime.syncNow();
    await runtime.syncNow();

    expect(w.calls).toEqual(asked);
    expect(runtime.getSnapshot()).toMatchObject({
      counts: { pending: 1 },
      phase: "expired",
    });
    expect(w.liveTimers()).toEqual([]);
  });

  it("when the network returns, it renews by itself, opens the copy again and sends the queue", async () => {
    const { runtime: first, w } = await queuedOffline();
    await first.stop();
    w.advance(73);
    const runtime = w.make();
    await runtime.start(organizationId);

    w.network.online = true;
    await runtime.syncNow();

    expect(runtime.getSnapshot()).toMatchObject({
      counts: { pending: 0 },
      leaseExpiresAt: "2026-10-20T13:00:00.000Z",
      phase: "ready",
      reason: null,
    });
    expect(runtime.context()).not.toBeNull();
    expect(w.calls.issueLease).toBe(2);
    expect(w.server.products.size).toBe(1);
  });

  it("a server that gives no answer (5xx, 429) to the renewal is the same as no network: expired, the device is not registered again", async () => {
    const { runtime: first, w } = await queuedOffline();
    await first.stop();
    w.advance(73);
    w.network.online = true;
    w.failures.issueLease.push(
      Object.assign(new Error("server down"), {
        code: "INTERNAL_SERVER_ERROR",
      }),
      Object.assign(new Error("throttled"), { code: "TOO_MANY_REQUESTS" })
    );
    const runtime = w.make();
    await runtime.start(organizationId);

    expect(runtime.getSnapshot()).toMatchObject({
      counts: { pending: 1 },
      phase: "expired",
      syncing: false,
    });
    expect(w.calls.registerDevice).toBe(1);

    // one try per sync, and the next one works
    await runtime.syncNow();
    expect(runtime.getSnapshot().phase).toBe("expired");
    await runtime.syncNow();
    expect(runtime.getSnapshot().phase).toBe("ready");
    expect(w.server.products.size).toBe(1);
  });

  it("a session the server refuses at the renewal goes as any refused session: the collections go, the queue stays", async () => {
    const { runtime: first, w } = await queuedOffline();
    await first.stop();
    w.advance(73);
    const runtime = w.make();
    await runtime.start(organizationId);
    const before = await queuedCommands(w);

    w.network.online = true;
    w.failures.issueLease.push(
      Object.assign(new Error("Unauthorized"), { code: "UNAUTHORIZED" })
    );
    await runtime.syncNow();

    expect(runtime.getSnapshot()).toMatchObject({
      phase: "unavailable",
      reason: "session_refused",
      sessionRefused: true,
    });
    expect(w.wiped).toEqual([`${userId}-${organizationId}`]);
    expect(w.keyValues.read(leaseKeyOf)).toBeNull();
    expect(await queuedCommands(w)).toEqual(before);
  });

  it("with the app open, the timer at the exp ends the access at once and the queue stays; the network back renews it without a restart", async () => {
    const { runtime, w } = await queuedOffline();
    const before = await queuedCommands(w);
    expect(w.liveTimers()).toHaveLength(1);

    w.advance(71);
    w.fireDueTimers();
    expect(runtime.getSnapshot().phase).toBe("ready");

    w.advance(1);
    const version = runtime.getSnapshot().dataVersion;
    w.fireDueTimers();
    expect(runtime.getSnapshot()).toMatchObject({
      counts: { pending: 1 },
      phase: "expired",
      reason: "offline_access_expired",
    });
    expect(runtime.getSnapshot().dataVersion).toBeGreaterThan(version);
    expect(runtime.context()).toBeNull();
    expect(await queuedCommands(w)).toEqual(before);

    w.network.online = true;
    await runtime.syncNow();
    expect(runtime.getSnapshot().phase).toBe("ready");
    expect(runtime.context()).not.toBeNull();
    expect(w.server.products.size).toBe(1);
    // a new timer at the new exp, and only that one
    expect(w.liveTimers()).toHaveLength(1);
    expect(w.liveTimers()[0]?.at).toBe(
      Date.parse(runtime.getSnapshot().leaseExpiresAt ?? "")
    );
  });

  it("tells apart an access that ended with the app open from one that was already ended at start", async () => {
    const { runtime: first, w } = await queuedOffline();
    expect(first.getSnapshot().expiredWhileOpen).toBe(false);
    w.advance(72);
    w.fireDueTimers();
    expect(first.getSnapshot()).toMatchObject({
      expiredWhileOpen: true,
      phase: "expired",
    });

    await first.stop();
    const second = w.make();
    await second.start(organizationId);
    expect(second.getSnapshot()).toMatchObject({
      expiredWhileOpen: false,
      phase: "expired",
    });

    w.network.online = true;
    await first.start(organizationId);
    expect(first.getSnapshot()).toMatchObject({
      expiredWhileOpen: false,
      phase: "ready",
    });
  });

  it("the renewed access forgets that it ended with the app open", async () => {
    const { runtime, w } = await queuedOffline();
    w.advance(72);
    w.fireDueTimers();
    expect(runtime.getSnapshot().expiredWhileOpen).toBe(true);

    w.network.online = true;
    await runtime.syncNow();
    expect(runtime.getSnapshot()).toMatchObject({
      expiredWhileOpen: false,
      phase: "ready",
    });
  });

  it("a renewal the server refuses for another reason than the session is marked refused; no answer is not, and the next good one clears it", async () => {
    const { runtime: first, w } = await queuedOffline();
    await first.stop();
    w.advance(73);
    w.network.online = true;
    w.failures.issueLease.push(
      Object.assign(new Error("server down"), {
        code: "INTERNAL_SERVER_ERROR",
      }),
      Object.assign(new Error("unknown device"), { code: "NOT_FOUND" })
    );
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(runtime.getSnapshot()).toMatchObject({
      phase: "expired",
      renewalRefused: false,
      syncing: false,
    });

    await runtime.syncNow();
    expect(runtime.getSnapshot()).toMatchObject({
      online: true,
      phase: "expired",
      renewalRefused: true,
      syncing: false,
    });
    // the queue is intact and nothing was forgotten
    expect(runtime.getSnapshot().counts.pending).toBe(1);
    expect(w.keyValues.read("polaris.offline.device")).toBe(uuid(701));

    await runtime.syncNow();
    expect(runtime.getSnapshot()).toMatchObject({
      phase: "ready",
      renewalRefused: false,
    });
  });

  it("a refusal followed by no answer from the server is no longer a refusal", async () => {
    const { runtime: first, w } = await queuedOffline();
    await first.stop();
    w.advance(73);
    const runtime = w.make();
    await runtime.start(organizationId); // offline: expired, nothing tried
    w.network.online = true;
    w.failures.issueLease.push(
      Object.assign(new Error("unknown device"), { code: "NOT_FOUND" }),
      Object.assign(new Error("server down"), {
        code: "INTERNAL_SERVER_ERROR",
      })
    );

    await runtime.syncNow();
    expect(runtime.getSnapshot().renewalRefused).toBe(true);
    await runtime.syncNow();
    expect(runtime.getSnapshot()).toMatchObject({
      online: true,
      phase: "expired",
      renewalRefused: false,
      syncing: false,
    });
  });

  it("a timer that has not fired yet (a tab in the background) never lets a command in after the exp, and the next sync ends the access", async () => {
    const { runtime, w } = await queuedOffline();
    w.advance(72);

    expect(runtime.context()).toBeNull();
    await runtime.syncNow();
    expect(runtime.getSnapshot()).toMatchObject({
      counts: { pending: 1 },
      phase: "expired",
    });
  });

  it("a lease renewed by a sync moves the timer to the new exp", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    w.advance(65); // due for renewal
    await runtime.syncNow();

    expect(w.calls.issueLease).toBe(2);
    expect(runtime.getSnapshot().leaseExpiresAt).toBe(
      "2026-10-20T05:00:00.000Z"
    );
    expect(w.liveTimers().map((timer) => timer.at)).toEqual([
      Date.parse("2026-10-20T05:00:00.000Z"),
    ]);
    w.advance(8); // past the first lease's exp, well before the new one
    w.fireDueTimers();
    expect(runtime.getSnapshot().phase).toBe("ready");
  });

  it("stopping cancels the timer, so the first organization's exp does not touch the next one", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await runtime.stop();
    expect(w.liveTimers()).toEqual([]);

    w.advance(10);
    await runtime.start("org-2");
    w.advance(63); // past the first lease's exp, before the second one's
    w.fireDueTimers();
    expect(runtime.getSnapshot().phase).toBe("ready");
    expect(runtime.context()?.organizationId).toBe("org-2");
  });

  it("a renewal whose stores fail to open again goes back to the expired state, never stuck renewing, and the next sync tries again", async () => {
    const { runtime: first, w } = await queuedOffline();
    await first.stop();
    w.advance(73);
    const runtime = w.make();
    await runtime.start(organizationId);

    w.network.online = true;
    w.gates.openStoresFailures = 1;
    await runtime.syncNow();
    expect(runtime.getSnapshot()).toMatchObject({
      counts: { pending: 1 },
      phase: "expired",
      syncing: false,
    });

    await runtime.syncNow();
    expect(runtime.getSnapshot().phase).toBe("ready");
    expect(w.server.products.size).toBe(1);
  });

  it("a renewal whose stores do not open even for the queue ends unavailable with the local message, after one renewal and nothing more asked", async () => {
    const { runtime: first, w } = await queuedOffline();
    await first.stop();
    w.advance(73);
    const runtime = w.make();
    await runtime.start(organizationId);

    w.network.online = true;
    w.gates.openStoresFailures = 2;
    const asked = w.calls.issueLease;
    await runtime.syncNow();

    const snapshot = runtime.getSnapshot();
    expect(snapshot).toMatchObject({
      phase: "unavailable",
      reason: "opfs_failed",
      syncing: false,
    });
    expect(isBrowserFailure(snapshot.reason)).toBe(true);
    expect(w.calls.issueLease).toBe(asked + 1);
  });

  it("a renewal that fails after the stores opened closes them before going back to the expired state", async () => {
    const { runtime: first, w } = await queuedOffline();
    await first.stop();
    w.advance(73);
    const runtime = w.make();
    await runtime.start(organizationId);
    const namespaceKey = `${userId}-${organizationId}`;
    const writer = w.stores.get(namespaceKey)?.writer;
    if (!writer) {
      throw new Error("no stores");
    }
    const readMeta = writer.readMeta.bind(writer);
    writer.readMeta = () => {
      writer.readMeta = readMeta;
      return Promise.reject(new Error("opfs_read_failed"));
    };
    const closedBefore = w.closed.length;

    w.network.online = true;
    await runtime.syncNow();

    // the expired stores, then the ones the failed open kept
    expect(w.closed.length).toBe(closedBefore + 2);
    expect(runtime.getSnapshot()).toMatchObject({
      counts: { pending: 1 },
      phase: "expired",
      syncing: false,
    });
    await runtime.syncNow();
    expect(runtime.getSnapshot().phase).toBe("ready");
  });

  it("the timer firing while a sync is renewing the lease is undone by the new lease: the screens come back in the same sync", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    w.advance(65); // due for renewal
    let release: () => void = () => undefined;
    w.gates.issueLease = new Promise((resolve) => {
      release = resolve;
    });
    const sync = runtime.syncNow();
    await vi.waitFor(() => expect(w.calls.issueLease).toBe(2));

    w.advance(8); // the first lease's exp passes while the renewal is on its way
    w.fireDueTimers();
    expect(runtime.getSnapshot().phase).toBe("expired");
    expect(runtime.context()).toBeNull();

    release();
    await sync;
    expect(runtime.getSnapshot()).toMatchObject({
      phase: "ready",
      reason: null,
    });
    expect(runtime.context()).not.toBeNull();
  });

  it("renewing that fails while the old lease runs out on the way leaves the access expired, not ready on the old lease", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    w.advance(71.9); // due, still usable
    let release: () => void = () => undefined;
    w.gates.issueLease = new Promise((resolve) => {
      release = resolve;
    });
    w.failures.issueLease.push(new Error("server down"));
    const sync = runtime.syncNow();
    await vi.waitFor(() => expect(w.calls.issueLease).toBe(2));
    w.advance(0.2);
    release();
    await sync;

    expect(runtime.getSnapshot()).toMatchObject({
      phase: "expired",
      syncing: false,
    });
    expect(runtime.context()).toBeNull();
  });

  it("a sync of the first organization whose lease arrives after the switch never touches the second one", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    w.advance(65); // due for renewal
    let release: () => void = () => undefined;
    w.gates.issueLease = new Promise((resolve) => {
      release = resolve;
    });
    const sync = runtime.syncNow();
    await vi.waitFor(() => expect(w.calls.issueLease).toBe(2));

    await runtime.start("org-2");
    const second = runtime.getSnapshot().leaseExpiresAt;
    release();
    await sync;

    expect(runtime.context()?.organizationId).toBe("org-2");
    expect(runtime.getSnapshot().leaseExpiresAt).toBe(second);
    expect(w.liveTimers().map((timer) => timer.at)).toEqual([
      Date.parse(second ?? ""),
    ]);
  });
});

/** The refusal the server gives for lack of the legal acceptance (ADR 0100), shaped like the oRPC one. */
function legalRefusal(): Error {
  return Object.assign(new Error("legal acceptance required"), {
    code: "FORBIDDEN",
    data: {
      pending: [{ document: "terms", version: 2 }],
      reason: "legal_acceptance_required",
    },
    status: 403,
  });
}

describe("a server that waits for the legal acceptance", () => {
  const scope = `${userId}-${organizationId}`;
  const leaseKeyName = `polaris.offline.lease.${userId}.${organizationId}`;

  function refuseAcceptance(w: ReturnType<typeof world>) {
    w.failures.push = true;
    w.failures.pushCode = "FORBIDDEN";
    w.failures.pushData = {
      pending: [{ document: "terms", version: 2 }],
      reason: "legal_acceptance_required",
    };
  }

  async function commandsOf(w: ReturnType<typeof world>) {
    const kept = w.stores.get(scope);
    return (await kept?.outbox.snapshot())?.commands ?? [];
  }

  it("pauses the sync: the queue waits, nothing is rejected or deleted, and the session is not refused", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    await queueProduct(runtime, "Calça", 2);
    const device = w.keyValues.read("polaris.offline.device");
    const lease = w.keyValues.read(leaseKeyName);
    expect(device).not.toBeNull();
    expect(lease).not.toBeNull();

    refuseAcceptance(w);
    await runtime.syncNow();

    expect(w.calls.push).toBeGreaterThan(0);
    const commands = await commandsOf(w);
    expect(commands.map((c) => c.status)).toEqual(["pending", "pending"]);
    expect(commands.map((c) => c.commandId)).toEqual([uuid(101), uuid(102)]);
    expect(runtime.getSnapshot().counts).toMatchObject({
      pending: 2,
      rejected: 0,
      sending: 0,
    });
    expect(w.wiped).toEqual([]);
    expect(w.purged).toEqual([]);
    expect(w.keyValues.read(leaseKeyName)).toBe(lease);
    expect(w.keyValues.read("polaris.offline.device")).toBe(device);
    expect(w.keyValues.read("polaris.offline.namespaces")).toContain(userId);
    expect(runtime.context()).not.toBeNull();
    expect(runtime.getSnapshot()).toMatchObject({
      bootstrapped: true,
      legalAcceptanceRequired: true,
      phase: "ready",
      reason: "legal_acceptance_required",
      sessionRefused: false,
      syncing: false,
    });
  });

  it("sends the same two commands at the next sync that the server accepts, and the pause ends", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    await queueProduct(runtime, "Calça", 2);
    refuseAcceptance(w);
    await runtime.syncNow();
    expect(runtime.getSnapshot().legalAcceptanceRequired).toBe(true);

    w.failures.push = false;
    w.failures.pushCode = undefined;
    w.failures.pushData = undefined;
    await runtime.syncNow();

    expect(w.server.products.size).toBe(2);
    expect(await commandsOf(w)).toEqual([]);
    expect(runtime.getSnapshot()).toMatchObject({
      legalAcceptanceRequired: false,
      phase: "ready",
      reason: null,
      sessionRefused: false,
    });
    expect(runtime.getSnapshot().counts).toMatchObject({
      pending: 0,
      rejected: 0,
    });
    expect(w.wiped).toEqual([]);
    expect(w.purged).toEqual([]);
  });

  it("contrast: a FORBIDDEN without the acceptance reason, or with another one, is still a refused session", async () => {
    for (const data of [undefined, { reason: "something_else" }]) {
      const w = world();
      const runtime = w.make();
      // biome-ignore lint/performance/noAwaitInLoops: each shape is tried on its own world
      await runtime.start(organizationId);
      await queueProduct(runtime, "Camiseta", 1);
      w.failures.push = true;
      w.failures.pushCode = "FORBIDDEN";
      w.failures.pushData = data;
      await runtime.syncNow();

      expect(runtime.getSnapshot()).toMatchObject({
        legalAcceptanceRequired: false,
        sessionRefused: true,
      });
      expect(w.wiped).toEqual([scope]);
      expect(w.keyValues.read(leaseKeyName)).toBeNull();
    }
  });

  it("at start, keeps the remembered device when asking whose it is gets the acceptance refusal", async () => {
    const w = world();
    await w.make().start(organizationId);
    const device = w.keyValues.read("polaris.offline.device");
    const lease = w.keyValues.read(leaseKeyName);
    const registered = w.calls.registerDevice;
    const issued = w.calls.issueLease;

    w.failures.deviceIsMineError = legalRefusal();
    const runtime = w.make();
    await runtime.start(organizationId);

    expect(w.calls.registerDevice).toBe(registered);
    expect(w.calls.issueLease).toBe(issued);
    expect(w.keyValues.read("polaris.offline.device")).toBe(device);
    expect(w.keyValues.read(leaseKeyName)).toBe(lease);
    expect(w.wiped).toEqual([]);
    expect(w.purged).toEqual([]);
    expect(runtime.getSnapshot()).toMatchObject({
      legalAcceptanceRequired: true,
      phase: "unavailable",
      reason: "legal_acceptance_required",
      sessionRefused: false,
    });
  });

  it("at start with no lease in cache, a refused lease keeps the device, registers nothing again and deletes nothing", async () => {
    const w = world();
    await w.make().start(organizationId);
    const device = w.keyValues.read("polaris.offline.device");
    const registered = w.calls.registerDevice;
    w.keyValues.remove(leaseKeyName);

    w.failures.issueLease.push(legalRefusal());
    const runtime = w.make();
    await runtime.start(organizationId);

    expect(w.calls.registerDevice).toBe(registered);
    expect(w.keyValues.read("polaris.offline.device")).toBe(device);
    expect(w.wiped).toEqual([]);
    expect(w.purged).toEqual([]);
    expect(runtime.getSnapshot()).toMatchObject({
      legalAcceptanceRequired: true,
      phase: "unavailable",
      reason: "legal_acceptance_required",
      sessionRefused: false,
    });
    expect(runtime.context()).toBeNull();

    // once accepted, the next start opens normally with the same device
    const later = w.make();
    await later.start(organizationId);
    expect(later.getSnapshot()).toMatchObject({
      legalAcceptanceRequired: false,
      phase: "ready",
      reason: null,
    });
    expect(w.calls.registerDevice).toBe(registered);
  });

  it("the work source of an update throws while the sync is stopped by the acceptance, and not after it goes through", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    refuseAcceptance(w);

    await expect(runtime.workSource().sync()).rejects.toThrow(
      "legal_acceptance_required"
    );

    w.failures.push = false;
    w.failures.pushCode = undefined;
    w.failures.pushData = undefined;
    await expect(runtime.workSource().sync()).resolves.toBeUndefined();
  });
});

function closedRefusal(): Error {
  return Object.assign(new Error("organization closed"), {
    code: "FORBIDDEN",
    data: { reason: "organization_closed" },
    status: 403,
  });
}

describe("a server that says the organization was closed", () => {
  const scope = `${userId}-${organizationId}`;
  const leaseKeyName = `polaris.offline.lease.${userId}.${organizationId}`;
  const sessionUserKey = "polaris.offline.session-user";

  async function commandsOf(w: ReturnType<typeof world>) {
    const kept = w.stores.get(scope);
    return ((await kept?.outbox.snapshot())?.commands ?? []).map(
      ({ commandId, payload, status, type }) => ({
        commandId,
        payload,
        status,
        type,
      })
    );
  }

  async function expectClosedDrop(
    w: ReturnType<typeof world>,
    runtime: ReturnType<ReturnType<typeof world>["make"]>,
    before: Awaited<ReturnType<typeof commandsOf>>,
    device: string | null
  ) {
    expect(runtime.getSnapshot()).toMatchObject({
      bootstrapped: false,
      organizationClosed: true,
      phase: "unavailable",
      reason: "organization_closed",
      sessionRefused: false,
    });
    expect(runtime.context()).toBeNull();
    expect(w.wiped).toEqual([scope]);
    expect(w.purged).toEqual([]);
    expect(w.keyValues.read(leaseKeyName)).toBeNull();
    expect(w.keyValues.read("polaris.offline.device")).toBe(device);
    expect(w.keyValues.read(sessionUserKey)).toBe(userId);
    expect(await commandsOf(w)).toEqual(before);
  }

  it("on the push: the collections and the lease go, the queue stays as it was, and the session is not refused", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    await queueProduct(runtime, "Calça", 2);
    const before = await commandsOf(w);
    const device = w.keyValues.read("polaris.offline.device");
    expect(before).toHaveLength(2);

    w.failures.push = true;
    w.failures.pushCode = "FORBIDDEN";
    w.failures.pushData = { reason: "organization_closed" };
    await runtime.syncNow();

    expect(w.calls.push).toBeGreaterThan(0);
    await expectClosedDrop(w, runtime, before, device);
    const pushes = w.calls.push;
    await runtime.syncNow();
    expect(w.calls.push).toBe(pushes);
  });

  it("on the renewal of the lease, at a sync: the same drop, and never the refused session", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    const before = await commandsOf(w);
    const device = w.keyValues.read("polaris.offline.device");

    w.advance(73); // the lease ended, so the sync has to ask for a new one
    w.failures.issueLease.push(closedRefusal());
    await runtime.syncNow();

    await expectClosedDrop(w, runtime, before, device);
  });

  it("on the renewal while a cached lease still works: the cached lease does not stand in for a closed store", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    const before = await commandsOf(w);
    const device = w.keyValues.read("polaris.offline.device");

    w.advance(61); // inside the 12 h before the exp: the sync renews, and the old lease would still do
    w.failures.issueLease.push(closedRefusal());
    await runtime.syncNow();

    await expectClosedDrop(w, runtime, before, device);
  });

  it("on the lease asked at start: the device is not forgotten nor registered again, the collections go and the queue stays", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    await queueProduct(first, "Camiseta", 1);
    const before = await commandsOf(w);
    await first.stop();
    const device = w.keyValues.read("polaris.offline.device");
    const registered = w.calls.registerDevice;
    w.keyValues.remove(leaseKeyName);

    w.failures.issueLease.push(closedRefusal());
    const runtime = w.make();
    await runtime.start(organizationId);

    expect(w.calls.registerDevice).toBe(registered);
    await expectClosedDrop(w, runtime, before, device);
  });

  it("told by a screen's own read: the same drop, once, and the remembered user stays", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    const before = await commandsOf(w);
    const device = w.keyValues.read("polaris.offline.device");

    await runtime.dropClosedCopy(organizationId);
    await runtime.dropClosedCopy(organizationId);

    await expectClosedDrop(w, runtime, before, device);
  });

  it("told while the runtime is still starting: the drop waits for the start, which does not undo it", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    await queueProduct(first, "Camiseta", 1);
    const before = await commandsOf(w);
    await first.stop();
    const device = w.keyValues.read("polaris.offline.device");
    w.keyValues.remove(leaseKeyName);

    let release: () => void = () => undefined;
    w.gates.issueLease = new Promise<void>((resolve) => {
      release = resolve;
    });
    const runtime = w.make();
    const starting = runtime.start(organizationId);
    const dropping = runtime.dropClosedCopy(organizationId);
    release();
    await Promise.all([starting, dropping]);

    await expectClosedDrop(w, runtime, before, device);
  });

  it("told before the runtime started for the store: the start that follows drops the copy instead of opening it", async () => {
    const w = world();
    const first = w.make();
    await first.start(organizationId);
    await queueProduct(first, "Camiseta", 1);
    const before = await commandsOf(w);
    await first.stop();
    const device = w.keyValues.read("polaris.offline.device");
    const leases = w.calls.issueLease;

    const runtime = w.make();
    await runtime.dropClosedCopy(organizationId);
    expect(w.wiped).toEqual([]);
    await runtime.start(organizationId);

    expect(w.calls.issueLease).toBe(leases);
    await expectClosedDrop(w, runtime, before, device);
  });

  it("told for a store this runtime does not have open: its lease goes now, and nothing of the open store", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    const otherLease = `polaris.offline.lease.${userId}.org-2`;
    w.keyValues.write(otherLease, "{}");

    await runtime.dropClosedCopy("org-2");

    expect(w.keyValues.read(otherLease)).toBeNull();
    expect(w.keyValues.read(leaseKeyName)).not.toBeNull();
    expect(w.wiped).toEqual([]);
    expect(runtime.getSnapshot()).toMatchObject({
      organizationClosed: false,
      phase: "ready",
    });
  });

  it("stopping clears the mark: another store opens as usual", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await runtime.dropClosedCopy(organizationId);
    expect(runtime.getSnapshot().organizationClosed).toBe(true);

    await runtime.stop();
    expect(runtime.getSnapshot().organizationClosed).toBe(false);
    await runtime.start("org-2");
    expect(runtime.getSnapshot()).toMatchObject({
      organizationClosed: false,
      phase: "ready",
    });
  });

  it("contrast: a FORBIDDEN with no reason on the push is a refused session, not a closed store", async () => {
    const w = world();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    w.failures.push = true;
    w.failures.pushCode = "FORBIDDEN";
    await runtime.syncNow();

    expect(runtime.getSnapshot()).toMatchObject({
      organizationClosed: false,
      reason: "session_refused",
      sessionRefused: true,
    });
  });
});

describe("conexão com prova (F7)", () => {
  const leaseKeyName = `polaris.offline.lease.${userId}.${organizationId}`;

  /** Starts proven online, with one command queued; then the connection can be flipped. */
  async function readyThenFlip(
    w: ReturnType<typeof world>,
    flags: { proven: boolean; mayTry: boolean }
  ) {
    const runtime = await readyWithQueue(w, {
      isOnline: () => flags.proven,
      mayTry: () => flags.mayTry,
    });
    return runtime;
  }

  async function readyWithQueue(
    w: ReturnType<typeof world>,
    extra: Partial<RuntimeDependencies> = {}
  ) {
    const runtime = w.make(null, extra);
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    return runtime;
  }

  describe("an answer that did not come from the Worker is no refusal", () => {
    it("a 403 without the mark keeps the copy, the lease and the session", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      const lease = w.keyValues.read(leaseKeyName);
      w.failures.pushError = new NoWorkerAnswerError("intercepted");

      await runtime.syncNow();

      expect(runtime.getSnapshot()).toMatchObject({
        phase: "ready",
        reason: null,
        sessionRefused: false,
      });
      expect(w.wiped).toEqual([]);
      expect(w.purged).toEqual([]);
      expect(w.keyValues.read(leaseKeyName)).toBe(lease);
      expect(runtime.context()).not.toBeNull();
      expect(runtime.getSnapshot().counts.pending).toBe(1);
    });

    it("an oRPC FORBIDDEN from the Worker drops the copy, as before", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      w.failures.pushError = Object.assign(new Error("forbidden"), {
        code: "FORBIDDEN",
      });

      await runtime.syncNow();

      expect(runtime.getSnapshot()).toMatchObject({
        phase: "unavailable",
        sessionRefused: true,
      });
      expect(w.wiped).toEqual([scopeOf()]);
      expect(w.keyValues.read(leaseKeyName)).toBeNull();
    });

    it("a FORBIDDEN for the legal acceptance is an acceptance, never a refused session", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      w.failures.pushError = Object.assign(new Error("forbidden"), {
        code: "FORBIDDEN",
        data: { reason: "legal_acceptance_required" },
      });

      await runtime.syncNow();

      expect(runtime.getSnapshot()).toMatchObject({
        legalAcceptanceRequired: true,
        phase: "ready",
        reason: "legal_acceptance_required",
        sessionRefused: false,
      });
      expect(w.wiped).toEqual([]);
      expect(w.keyValues.read(leaseKeyName)).not.toBeNull();
    });

    function scopeOf() {
      return `${userId}-${organizationId}`;
    }
  });

  describe("how a failed sync ends", () => {
    it("a network failure is no 'sync_failed': reason stays null and online follows the connection", async () => {
      const w = world();
      let proven = true;
      const runtime = await readyWithQueue(w, {
        isOnline: () => proven,
        mayTry: () => true,
      });
      w.failures.pushError = new TypeError("Failed to fetch");
      // the connection decides the state while the try is on its way
      w.gates.push = Promise.resolve().then(() => {
        proven = false;
      });

      await runtime.syncNow();

      expect(runtime.getSnapshot()).toMatchObject({
        online: false,
        reason: null,
        syncing: false,
      });
      expect(runtime.getSnapshot().counts.pending).toBe(1);
    });

    it("a network failure with the connection still proven keeps online true", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      w.failures.pushError = new TypeError("Failed to fetch");

      await runtime.syncNow();

      expect(runtime.getSnapshot()).toMatchObject({
        online: true,
        reason: null,
      });
    });

    it("a Worker killed for CPU (1102) is not offline and says nothing for 60 s; then 'server_busy', never 'sync_failed'", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      // what oRPC throws for the platform's HTML 503 (`server_failed`: cf-ray, no mark), named by the connection
      w.failures.pushError = new ORPCError("SERVICE_UNAVAILABLE", {
        data: { reason: PLATFORM_CUT_REASON },
        status: 503,
      });

      await runtime.syncNow();
      expect(runtime.getSnapshot()).toMatchObject({
        online: true,
        reason: null,
        syncing: false,
      });
      expect(runtime.retriesQuietly()).toBe(true);
      expect(runtime.getSnapshot().counts.pending).toBe(1);

      w.advance(59 / 3600);
      await runtime.syncNow();
      expect(runtime.getSnapshot().reason).toBeNull();

      w.advance(1 / 3600); // 60 s in a row with no good sync
      await runtime.syncNow();
      expect(runtime.getSnapshot().reason).toBe("server_busy");
      expect(syncStatusLabel(runtime.getSnapshot()).short).toBe("Ocupado · 1");
      expect(runtime.retriesQuietly()).toBe(false);
      expect(runtime.getSnapshot().counts.pending).toBe(1);
      // the queue was not sent: an update must not take it for done
      await expect(runtime.workSource().sync()).rejects.toThrow("sync_failed");
    });

    it("the Worker's own 503 server_busy (a fault it answered) is quiet for 60 s and then 'sync_failed', never 'Ocupado'", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      w.failures.pushError = new ORPCError("SERVICE_UNAVAILABLE", {
        data: { reason: "server_busy" },
        status: 503,
      });

      await runtime.syncNow();
      expect(runtime.getSnapshot().reason).toBeNull();
      expect(runtime.retriesQuietly()).toBe(true);

      w.advance(60 / 3600);
      await runtime.syncNow();
      expect(runtime.getSnapshot().reason).toBe("sync_failed");
      expect(syncStatusLabel(runtime.getSnapshot()).short).toBe("Envio falhou");
    });

    it("a good sync between two deaths for CPU starts the 60 s again", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      const died = new ORPCError("SERVICE_UNAVAILABLE", {
        data: { reason: PLATFORM_CUT_REASON },
        status: 503,
      });
      w.failures.pushError = died;
      await runtime.syncNow();
      w.advance(50 / 3600);
      w.failures.pushError = undefined;
      await runtime.syncNow();
      expect(runtime.retriesQuietly()).toBe(false);

      await queueProduct(runtime, "Boné", 1);
      w.failures.pushError = died;
      w.advance(20 / 3600);
      await runtime.syncNow();
      expect(runtime.getSnapshot().reason).toBeNull();
      expect(runtime.retriesQuietly()).toBe(true);
    });

    it("a death for CPU long after the last one starts a quiet minute of its own, and no answer is never retried quietly", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      const died = new ORPCError("SERVICE_UNAVAILABLE", {
        data: { reason: PLATFORM_CUT_REASON },
        status: 503,
      });
      w.failures.pushError = died;
      await runtime.syncNow();
      w.advance(10 / 60); // 10 min with no sync at all (the page hidden)
      await runtime.syncNow();
      expect(runtime.getSnapshot().reason).toBeNull();
      expect(runtime.retriesQuietly()).toBe(true);

      w.failures.pushError = new TypeError("Failed to fetch");
      await runtime.syncNow();
      expect(runtime.retriesQuietly()).toBe(false);
    });

    it("a server failure (5xx) is 'sync_failed'", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      w.failures.pushError = Object.assign(new Error("boom"), {
        code: "INTERNAL_SERVER_ERROR",
      });

      await runtime.syncNow();

      expect(runtime.getSnapshot()).toMatchObject({
        reason: "sync_failed",
        sessionRefused: false,
      });
    });

    it("a 413 on the one command left keeps it queued, as 'sync_failed' and not as a rejection", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      w.failures.pushError = Object.assign(new Error("too large"), {
        code: "PAYLOAD_TOO_LARGE",
        status: 413,
      });

      await runtime.syncNow();

      expect(runtime.getSnapshot()).toMatchObject({
        counts: { pending: 1, rejected: 0, sending: 0 },
        reason: "sync_failed",
        sessionRefused: false,
      });
    });
  });

  describe("the state never stops the real try", () => {
    it("with the connection not proven but the browser able, the sync pushes for real", async () => {
      const w = world();
      const flags = { mayTry: true, proven: true };
      const runtime = await readyThenFlip(w, flags);
      flags.proven = false;
      const before = w.calls.push;

      await runtime.syncNow();

      expect(w.calls.push).toBeGreaterThan(before);
      expect(runtime.getSnapshot().counts.pending).toBe(0);
    });

    it("when nothing may leave, the push is not called and the sync ends as no answer", async () => {
      const w = world();
      const flags = { mayTry: true, proven: true };
      const runtime = await readyThenFlip(w, flags);
      flags.proven = false;
      flags.mayTry = false;

      await runtime.syncNow();

      expect(w.calls.push).toBe(0);
      expect(runtime.getSnapshot()).toMatchObject({ online: false });
      expect(runtime.getSnapshot().counts.pending).toBe(1);
    });
  });

  describe("'Sair' tries the send for real", () => {
    it("rejects with 'offline' when the push got no answer", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      const workspace = runtime.logoutWorkspace();
      w.failures.pushError = new TypeError("Failed to fetch");

      await expect(workspace?.trySync()).rejects.toThrow("offline");
    });

    it("rejects with 'offline' when the answer was not the Worker's", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      const workspace = runtime.logoutWorkspace();
      w.failures.pushError = new NoWorkerAnswerError("unproven");

      await expect(workspace?.trySync()).rejects.toThrow("offline");
    });

    it("does not reject when the server answered, even with a failure", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      const workspace = runtime.logoutWorkspace();
      w.failures.pushError = Object.assign(new Error("boom"), {
        code: "INTERNAL_SERVER_ERROR",
      });

      await expect(workspace?.trySync()).resolves.toBeUndefined();
    });

    it("sends with the connection not proven when the browser may try", async () => {
      const w = world();
      const flags = { mayTry: true, proven: true };
      const runtime = await readyThenFlip(w, flags);
      flags.proven = false;

      await expect(runtime.logoutWorkspace()?.trySync()).resolves.toBe(
        undefined
      );
      expect(w.calls.push).toBeGreaterThan(0);
    });

    it("rejects with 'offline' without trying when nothing may leave", async () => {
      const w = world();
      const flags = { mayTry: true, proven: true };
      const runtime = await readyThenFlip(w, flags);
      flags.proven = false;
      flags.mayTry = false;

      await expect(runtime.logoutWorkspace()?.trySync()).rejects.toThrow(
        "offline"
      );
      expect(w.calls.push).toBe(0);
    });
  });

  it("never sends the queue of user A under the session of user B", async () => {
    const w = world();
    const runtime = await readyWithQueue(w);
    w.session.user = "user-2";

    await runtime.syncNow();

    expect(w.calls.push).toBe(0);
    expect(w.server.executions).toBe(0);
    expect(runtime.getSnapshot()).toMatchObject({
      phase: "unavailable",
      reason: "session_changed",
    });
  });

  describe("one pull after the push", () => {
    it("pulls once per sync with the cursor ready, with or without a queue", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      w.calls.pull = 0;

      await runtime.syncNow(); // sends the product, then catches up
      expect(w.calls.pull).toBe(1);

      await runtime.syncNow(); // nothing queued
      expect(w.calls.pull).toBe(2);
    });

    it("counts the queue as soon as the push answered, before the pull ends", async () => {
      const w = world();
      const runtime = await readyWithQueue(w);
      expect(runtime.getSnapshot().counts.pending).toBe(1);
      const gate = deferred();
      w.gates.pull = gate.promise;
      w.calls.pull = 0;

      const sync = runtime.syncNow();
      await vi.waitFor(() => expect(w.calls.pull).toBe(1));

      expect(runtime.getSnapshot().counts.pending).toBe(0);
      expect(runtime.getSnapshot().syncing).toBe(true);
      gate.release();
      await sync;
      expect(runtime.getSnapshot().syncing).toBe(false);
    });
  });

  it("across two runtimes sharing a lock, one sync runs and the other does not push", async () => {
    const w = world();
    const exclusive = sharedLock();
    const first = await readyWithQueue(w, { exclusive });
    const second = w.make(null, { exclusive });
    await second.start(organizationId);
    const gate = deferred();
    w.gates.push = gate.promise;

    const running = first.syncNow();
    await vi.waitFor(() => expect(w.calls.push).toBe(1));
    await second.syncNow();

    expect(w.calls.push).toBe(1);
    gate.release();
    await running;
    expect(w.calls.push).toBe(1);
    expect(first.getSnapshot().counts.pending).toBe(0);
  });

  it("marks the phases of a sync in order", async () => {
    const w = world();
    const marks: string[] = [];
    const runtime = await readyWithQueue(w, { mark: (m) => marks.push(m) });
    marks.length = 0;

    await runtime.syncNow();

    expect(marks[0]).toBe("sync:start");
    expect(marks.at(-1)).toBe("sync:done");
    const order = [
      "sync:start",
      "sync:phase:sessao",
      "sync:phase:lease",
      "sync:phase:push",
      "sync:phase:contagens",
      "sync:phase:catchUp",
      "sync:done",
    ];
    expect(order.map((name) => marks.indexOf(name))).toEqual(
      [...order.map((name) => marks.indexOf(name))].sort((a, b) => a - b)
    );
    expect(order.every((name) => marks.includes(name))).toBe(true);
  });

  it("marks a plain pull when nothing was sent", async () => {
    const w = world();
    const marks: string[] = [];
    const runtime = w.make(null, { mark: (m) => marks.push(m) });
    await runtime.start(organizationId);
    marks.length = 0;

    await runtime.syncNow();

    expect(marks).toContain("sync:phase:pull");
    expect(marks).not.toContain("sync:phase:catchUp");
  });

  it("connectionChanged puts the connection state in the snapshot and tells the screens", async () => {
    const w = world();
    let proven = true;
    const runtime = w.make(null, { isOnline: () => proven });
    await runtime.start(organizationId);
    const heard = vi.fn();
    runtime.subscribe(heard);
    expect(runtime.getSnapshot().online).toBe(true);

    proven = false;
    runtime.connectionChanged();
    expect(runtime.getSnapshot().online).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);

    runtime.connectionChanged(); // nothing changed: nobody is told
    expect(heard).toHaveBeenCalledTimes(1);

    proven = true;
    runtime.connectionChanged();
    expect(runtime.getSnapshot().online).toBe(true);
  });
});

describe("the device check a start skips (the same session, linked in the last 12 h)", () => {
  const CHECK_KEY = "polaris.offline.device-checked";
  const record = (w: ReturnType<typeof world>) =>
    JSON.parse(w.keyValues.read(CHECK_KEY) ?? "null") as Record<
      string,
      unknown
    > | null;

  /** A first start of session `s-1` (it registers and takes a lease), then a stop, as a closed tab. */
  async function linked(options: { leaseHours?: number } = {}) {
    const w = world(options);
    w.session.id = "s-1";
    await w.make().start(organizationId);
    expect(w.calls.deviceIsMine).toBe(0);
    return w;
  }

  it("a reopening of the same session within 12 h opens without asking whose the device is", async () => {
    const w = await linked();
    w.advance(11.9);
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(runtime.getSnapshot().phase).toBe("ready");
    expect(runtime.context()?.deviceId).toBe(uuid(701));
    expect(w.calls).toMatchObject({
      deviceIsMine: 0,
      issueLease: 1,
      registerDevice: 1,
    });
  });

  it("the record names the session by its id, with the user, the device and the instant, and nothing else", async () => {
    const w = await linked();
    expect(Object.keys(record(w) ?? {}).sort()).toEqual([
      "checkedAt",
      "deviceId",
      "sessionId",
      "userId",
    ]);
    expect(record(w)).toEqual({
      checkedAt: new Date("2026-10-14T12:00:00.000Z").getTime(),
      deviceId: uuid(701),
      sessionId: "s-1",
      userId,
    });
  });

  it("a new session (the first start after a sign-in) asks, and the record moves to it", async () => {
    const w = await linked();
    w.session.id = "s-2";
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(runtime.getSnapshot().phase).toBe("ready");
    expect(w.calls.deviceIsMine).toBe(1);
    expect(record(w)).toMatchObject({ deviceId: uuid(701), sessionId: "s-2" });
  });

  it("a record of another user asks, even under the same session id", async () => {
    const w = await linked();
    w.keyValues.write(
      CHECK_KEY,
      JSON.stringify({ ...record(w), userId: "user-2" })
    );
    await w.make().start(organizationId);
    expect(w.calls.deviceIsMine).toBe(1);
  });

  it("a session of another user asks, and never lends the first user's device", async () => {
    const w = await linked();
    w.session.user = "user-2";
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(w.calls.deviceIsMine).toBe(1);
    expect(runtime.context()?.deviceId).not.toBe(uuid(701));
  });

  it("a record of another device asks", async () => {
    const w = await linked();
    w.keyValues.write(
      CHECK_KEY,
      JSON.stringify({ ...record(w), deviceId: uuid(799) })
    );
    await w.make().start(organizationId);
    expect(w.calls.deviceIsMine).toBe(1);
  });

  it("a record of 12 h or more asks, and so does a clock that went back", async () => {
    const w = await linked();
    w.advance(12);
    await w.make().start(organizationId);
    expect(w.calls.deviceIsMine).toBe(1);

    w.advance(-1);
    await w.make().start(organizationId);
    expect(w.calls.deviceIsMine).toBe(2);
  });

  it("a lease within 12 h of its end asks, even with a recent record", async () => {
    const w = await linked({ leaseHours: 20 });
    w.advance(9); // the record is 9 h old, the lease has 11 h left
    await w.make().start(organizationId);
    expect(w.calls.deviceIsMine).toBe(1);
  });

  it("without a lease of this store, the start asks", async () => {
    const w = await linked();
    w.keyValues.remove(`polaris.offline.lease.${userId}.${organizationId}`);
    await w.make().start(organizationId);
    expect(w.calls.deviceIsMine).toBe(1);
  });

  it("a cached lease that does not work for this device asks, whatever its expiry says", async () => {
    const w = await linked();
    const name = `polaris.offline.lease.${userId}.${organizationId}`;
    const cached = JSON.parse(w.keyValues.read(name) ?? "{}");
    w.keyValues.write(
      name,
      JSON.stringify({ ...cached, lease: "não.é.licença" })
    );
    await w.make().start(organizationId);
    expect(w.calls.deviceIsMine).toBe(1);
  });

  it("a session the server could not confirm (no answer, the remembered user) asks", async () => {
    const w = await linked();
    w.failures.sessionUser = new SessionUnreachableError("session_http_503");
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(runtime.getSnapshot().phase).toBe("ready");
    expect(w.calls.deviceIsMine).toBe(1);
  });

  it("an answer without a session id asks", async () => {
    const w = await linked();
    w.session.id = null;
    await w.make().start(organizationId);
    expect(w.calls.deviceIsMine).toBe(1);
  });

  it("after a session that changed hands the record is gone, and the next start asks", async () => {
    const w = await linked();
    const runtime = w.make();
    await runtime.start(organizationId);
    w.session.user = "user-2";
    w.advance(0.11);
    await runtime.syncNow();
    expect(runtime.getSnapshot().reason).toBe("session_changed");
    expect(w.keyValues.read(CHECK_KEY)).toBeNull();

    w.session.user = userId;
    await w.make().start(organizationId);
    expect(w.calls.deviceIsMine).toBe(1);
  });

  it("a logout takes the record with the lease, and forgetting the device leaves nothing", async () => {
    const w = await linked();
    const runtime = w.make();
    await runtime.start(organizationId);
    const workspace = runtime.logoutWorkspace();
    if (!workspace) {
      throw new Error("no workspace");
    }
    expect(await attemptLogout([workspace])).toEqual({ status: "ready" });
    expect(w.keyValues.read(CHECK_KEY)).toBeNull();
    runtime.forgetDevice();
    expect(w.keyValues.data.size).toBe(0);
  });

  it("forgetting the device takes the record", async () => {
    const w = await linked();
    const runtime = w.make();
    runtime.forgetDevice();
    expect(w.keyValues.read(CHECK_KEY)).toBeNull();
  });

  it("a device revoked between two starts: the next start finds no session and never asks; the next sign-in forgets the device", async () => {
    const w = await linked();
    // the revocation deletes the sessions linked to the device (`end_device_sessions`): get-session answers none
    w.session.signedIn = false;
    w.revoke(uuid(701));
    const pulls = w.calls.pull;
    const after = w.make();
    await after.start(organizationId);
    expect(after.getSnapshot()).toMatchObject({
      phase: "unavailable",
      reason: "no_session",
    });
    expect(after.context()).toBeNull();
    expect(w.calls.deviceIsMine).toBe(0);
    expect(w.calls.pull).toBe(pulls);

    // a sign-in is a new session: it asks, the device is no longer the user's, and another is registered
    w.session.signedIn = true;
    w.session.id = "s-2";
    const signedIn = w.make();
    await signedIn.start(organizationId);
    expect(w.calls.deviceIsMine).toBe(1);
    expect(signedIn.getSnapshot().phase).toBe("ready");
    expect(signedIn.context()?.deviceId).toBe(uuid(702));
    expect(record(w)).toMatchObject({ deviceId: uuid(702), sessionId: "s-2" });
  });

  it("a session whose check got no answer is never recorded by a lease, so its next start asks again", async () => {
    const w = await linked({ leaseHours: 20 });
    w.advance(9); // the lease is due: this start renews it
    w.session.id = "s-2";
    w.failures.deviceIsMine = true; // the cached lease stands in for the check
    const issued = w.calls.issueLease;
    const runtime = w.make();
    await runtime.start(organizationId);
    expect(runtime.getSnapshot().phase).toBe("ready");
    expect(w.calls.issueLease).toBe(issued + 1);
    expect(record(w)).toBeNull();

    w.failures.deviceIsMine = false;
    await w.make().start(organizationId);
    expect(w.calls.deviceIsMine).toBe(2);
    expect(record(w)).toMatchObject({ sessionId: "s-2" });
  });

  it("a lease renewed under a session another tab replaced does not write over the record of the new one", async () => {
    const w = await linked({ leaseHours: 20 });
    const first = w.make();
    await first.start(organizationId);
    w.session.id = "s-2"; // the same user signed in again in another tab
    const second = w.make();
    await second.start(organizationId);
    expect(record(w)).toMatchObject({ sessionId: "s-2" });

    w.advance(9);
    const issued = w.calls.issueLease;
    await first.syncNow();
    expect(w.calls.issueLease).toBe(issued + 1);
    expect(record(w)).toMatchObject({ sessionId: "s-2" });
  });

  it("a lease renewed under the recorded session moves its instant", async () => {
    const w = await linked({ leaseHours: 20 });
    const runtime = w.make();
    await runtime.start(organizationId);
    w.advance(9);
    await runtime.syncNow();
    expect(record(w)).toMatchObject({
      checkedAt: new Date("2026-10-14T21:00:00.000Z").getTime(),
      sessionId: "s-1",
    });
  });

  it("a session the server refuses on a push takes the record", async () => {
    const w = await linked();
    const runtime = w.make();
    await runtime.start(organizationId);
    await queueProduct(runtime, "Camiseta", 1);
    w.failures.push = true;
    w.failures.pushCode = "UNAUTHORIZED";
    await runtime.syncNow();
    expect(w.keyValues.read(CHECK_KEY)).toBeNull();
  });

  it("an api that cannot name the session asks at every start", async () => {
    const w = await linked();
    const { signedInSession: _unused, ...withoutSession } = w.api;
    await w.make(null, { api: withoutSession }).start(organizationId);
    expect(w.calls.deviceIsMine).toBe(1);
  });

  it("a failed write of the record does not fail the start", async () => {
    const w = world();
    w.session.id = "s-1";
    const { write } = w.keyValues;
    const runtime = w.make(null, {
      keyValues: {
        ...w.keyValues,
        write: (name, value) => {
          if (name === CHECK_KEY) {
            throw new Error("QuotaExceededError");
          }
          write(name, value);
        },
      },
    });
    await runtime.start(organizationId);
    expect(runtime.getSnapshot().phase).toBe("ready");
    expect(w.keyValues.read(CHECK_KEY)).toBeNull();
  });
});
