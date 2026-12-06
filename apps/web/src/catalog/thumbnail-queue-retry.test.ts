import { describe, expect, it } from "vitest";
import { ThumbnailCache } from "./thumbnail-cache";
import { ThumbnailLoader } from "./thumbnail-queue";
import type {
  ThumbnailBatchResult,
  ThumbnailTransport,
} from "./thumbnail-transport";

/**
 * The exact wait before a failed batch is tried again (the first wait is 2.000 ms, scaled by the jitter: from
 * 0.5 to 1.5 times the base), and what a connection event does: only the come-back from offline lifts a refusal.
 * The network, the clock and the connection are simulated.
 */
const settle = async () => {
  for (let round = 0; round < 6; round += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: each round lets the promises of the previous one run
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
};

class FakeClock {
  now = 0;
  private timers: { at: number; callback: () => void; id: number }[] = [];
  private next = 0;

  schedule = (callback: () => void, delayMs: number) => {
    this.next += 1;
    const id = this.next;
    this.timers.push({ at: this.now + delayMs, callback, id });
    return () => {
      this.timers = this.timers.filter((timer) => timer.id !== id);
    };
  };

  async advance(ms: number): Promise<void> {
    const until = this.now + ms;
    for (;;) {
      const [due] = this.timers
        .filter((timer) => timer.at <= until)
        .sort((a, b) => a.at - b.at);
      if (!due) {
        break;
      }
      this.timers = this.timers.filter((timer) => timer.id !== due.id);
      this.now = due.at;
      due.callback();
      // biome-ignore lint/performance/noAwaitInLoops: a timer may schedule the next one
      await settle();
    }
    this.now = until;
  }
}

class FakeConnection {
  online = true;
  private readonly listeners = new Set<() => void>();
  isOnline = () => this.online;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  set(online: boolean) {
    this.online = online;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

function setup(
  answer: (call: number) => ThumbnailBatchResult,
  random: () => number
) {
  const clock = new FakeClock();
  const connection = new FakeConnection();
  const calls: string[][] = [];
  const cache = new ThumbnailCache({
    createUrl: () => "blob:thumb",
    disk: null,
    now: () => clock.now,
    revokeUrl: () => undefined,
  });
  const transport: ThumbnailTransport = ({ ids }) => {
    calls.push([...ids]);
    return Promise.resolve(answer(calls.length));
  };
  const loader = new ThumbnailLoader({
    cache,
    isOnline: connection.isOnline,
    organizationId: "org-1",
    random,
    schedule: clock.schedule,
    subscribeOnline: connection.subscribe,
    transport,
  });
  return { calls, clock, connection, loader };
}

const failed = (): ThumbnailBatchResult => ({ kind: "failed" });

describe("ThumbnailLoader: espera entre tentativas e eventos de conexão", () => {
  it.each([
    [0, 1000],
    [0.25, 1500],
    [0.5, 2000],
    [0.99, 2980],
  ])(
    "com jitter %s, a primeira nova tentativa vem em %s ms, nem antes nem depois",
    async (jitter, waitMs) => {
      const { calls, clock, loader } = setup(failed, () => jitter);
      loader.show("a1");
      await settle();
      expect(calls).toHaveLength(1);
      await clock.advance(waitMs - 1);
      expect(calls).toHaveLength(1);
      await clock.advance(1);
      expect(calls).toHaveLength(2);
    }
  );

  it("um aviso de conexão sem volta do offline não desfaz a recusa: nada é pedido de novo", async () => {
    const { calls, connection, loader } = setup(
      (call) =>
        call === 1
          ? { kind: "refused" }
          : { items: new Map([["a1", null]]), kind: "ok" },
      () => 0.5
    );
    loader.show("a1");
    await settle();
    expect(calls).toHaveLength(1);
    connection.set(true);
    await settle();
    expect(calls).toHaveLength(1);
    connection.set(false);
    await settle();
    expect(calls).toHaveLength(1);
    connection.set(true);
    await settle();
    expect(calls).toHaveLength(2);
  });

  it("depois de uma recusa o transporte é chamado uma vez só, mesmo que um transporte que segue sendo chamado respondesse de outro jeito", async () => {
    const MAX_CALLS = 4;
    const { calls, clock, loader } = setup(
      // After MAX_CALLS the answer becomes a failure: a queue that does not stop fails the test and does not hang it.
      (call) => (call < MAX_CALLS ? { kind: "refused" } : failed()),
      () => 0.5
    );
    loader.show("a1");
    await settle();
    await clock.advance(120_000);
    expect(calls).toHaveLength(1);
  });
});
