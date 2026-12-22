import { describe, expect, it } from "vitest";
import { callKind, createReadGate } from "./read-gate";

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function clock(startAt = 0) {
  let now = startAt;
  let nextId = 0;
  const timers = new Map<number, { at: number; callback: () => void }>();
  const delays: number[] = [];
  return {
    advance: async (ms: number) => {
      const until = now + ms;
      for (;;) {
        const [due] = [...timers.entries()]
          .filter(([, timer]) => timer.at <= until)
          .sort(([, a], [, b]) => a.at - b.at);
        if (!due) {
          break;
        }
        timers.delete(due[0]);
        now = due[1].at;
        due[1].callback();
        // biome-ignore lint/performance/noAwaitInLoops: each timer lets the promises it settles run
        await flush();
      }
      now = until;
      await flush();
    },
    delays,
    now: () => now,
    schedule: (callback: () => void, delayMs: number) => {
      nextId += 1;
      const id = nextId;
      delays.push(delayMs);
      timers.set(id, { at: now + delayMs, callback });
      return () => {
        timers.delete(id);
      };
    },
    setNow: (value: number) => {
      now = value;
    },
  };
}

function gateOn(time: ReturnType<typeof clock>) {
  return createReadGate({ now: time.now, schedule: time.schedule });
}

function fillSlots(gate: ReturnType<typeof createReadGate>) {
  return Promise.all([0, 1, 2, 3].map(() => gate.acquire()));
}

async function settled(promise: Promise<unknown>) {
  let done = false;
  promise.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    }
  );
  await flush();
  return done;
}

describe("the retry budget window", () => {
  it("keeps counting a retry made 9.5 s ago and frees it at 10 s", () => {
    const time = clock();
    const gate = gateOn(time);
    for (let i = 0; i < 8; i += 1) {
      expect(gate.mayRetry()).toBe(true);
    }
    time.setNow(9500);
    expect(gate.mayRetry()).toBe(false);
    time.setNow(10_000);
    expect(gate.mayRetry()).toBe(true);
  });
});

describe("what is a read of the line", () => {
  it("is not a read when the address is not under /rpc/, whatever follows the first five characters", () => {
    expect(callKind("/api/product/list")).toBe("other");
    expect(callKind("/v1/x/report/dailySales")).toBe("other");
  });
});

describe("a read that is given up", () => {
  it("rejects with the reason the caller aborted with, before the line and while in it", async () => {
    const time = clock();
    const gate = gateOn(time);
    const early = new AbortController();
    const earlyReason = new Error("left early");
    early.abort(earlyReason);
    await expect(gate.acquire(early.signal)).rejects.toBe(earlyReason);

    await fillSlots(gate);
    const waiting = new AbortController();
    const outcome = gate.acquire(waiting.signal);
    const waitingReason = new Error("left while waiting");
    waiting.abort(waitingReason);
    await expect(outcome).rejects.toBe(waitingReason);
  });

  it("leaves the line: the slot that frees goes to the next one that still waits", async () => {
    const time = clock();
    const gate = gateOn(time);
    const releases = await fillSlots(gate);
    const gaveUp = new AbortController();
    const abandoned = gate.acquire(gaveUp.signal);
    abandoned.catch(() => undefined);
    const next = gate.acquire();
    gaveUp.abort();
    await flush();
    releases[0]?.();
    expect(await settled(next)).toBe(true);
    expect(gate.inFlight()).toBe(4);
  });
});

describe("the pause of a 429", () => {
  it("wakes the line when the pause ends, counted from now and not from the clock's origin", async () => {
    const time = clock(1000);
    const gate = gateOn(time);
    gate.pause(500);
    const read = gate.acquire();
    expect(time.delays).toContain(500);
    await time.advance(499);
    expect(await settled(read)).toBe(false);
    await time.advance(1);
    expect(await settled(read)).toBe(true);
  });

  it("a shorter pause that comes after a longer one does not shorten it", async () => {
    const time = clock();
    const gate = gateOn(time);
    gate.pause(30_000);
    gate.pause(1000);
    const read = gate.acquire();
    await time.advance(2000);
    expect(await settled(read)).toBe(false);
    await time.advance(28_000);
    expect(await settled(read)).toBe(true);
  });
});
