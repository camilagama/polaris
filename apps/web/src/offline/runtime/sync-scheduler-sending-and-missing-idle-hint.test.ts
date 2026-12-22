import { describe, expect, it } from "vitest";
import type { RuntimeSnapshot } from "./offline-runtime";
import {
  type SyncSchedulerDependencies,
  startSyncScheduler,
  TICK_MS,
} from "./sync-scheduler";

async function flush() {
  for (let i = 0; i < 30; i += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: each turn lets the next microtask run
    await Promise.resolve();
  }
}

type Runtime = SyncSchedulerDependencies["runtime"];

function setup(
  counts: { pending: number; sending: number },
  rest: Partial<Runtime>
) {
  const timers: { callback: () => void; delay: number }[] = [];
  startSyncScheduler({
    connection: {
      isOnline: () => true,
      subscribe: () => () => undefined,
      takeRetryAfterMs: () => null,
    },
    isVisible: () => true,
    onVisible: () => () => undefined,
    random: () => 0.5,
    runtime: {
      connectionChanged: () => undefined,
      getSnapshot: () =>
        ({
          counts: { ...counts, rejected: 0 },
          reason: null,
        }) as RuntimeSnapshot,
      retriesQuietly: () => false,
      syncNow: () => Promise.resolve(),
      ...rest,
    },
    schedule: (callback, delay) => {
      const timer = { callback, delay };
      timers.push(timer);
      return () => {
        timers.splice(timers.indexOf(timer), 1);
      };
    },
  });
  const nextTickDelayAfterOne = async () => {
    const [first] = timers.splice(0);
    expect(first?.delay).toBe(TICK_MS);
    first?.callback();
    await flush();
    return timers.at(-1)?.delay;
  };
  return { nextTickDelayAfterOne };
}

describe("when the interval doubles after a tick", () => {
  it("doubles after an answered, empty pull with nothing queued", async () => {
    const t = setup(
      { pending: 0, sending: 0 },
      { lastPullWasIdle: () => true }
    );

    expect(await t.nextTickDelayAfterOne()).toBe(2 * TICK_MS);
  });

  it("stays at 60 s while a command is still being sent, even after an empty pull", async () => {
    const t = setup(
      { pending: 0, sending: 1 },
      { lastPullWasIdle: () => true }
    );

    expect(await t.nextTickDelayAfterOne()).toBe(TICK_MS);
  });

  it("never doubles when the runtime cannot say whether the pull was idle", async () => {
    const t = setup({ pending: 0, sending: 0 }, {});

    expect(await t.nextTickDelayAfterOne()).toBe(TICK_MS);
  });
});
