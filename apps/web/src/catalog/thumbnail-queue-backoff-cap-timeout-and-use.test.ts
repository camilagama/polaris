import { describe, expect, it, vi } from "vitest";
import { ThumbnailCache } from "./thumbnail-cache";
import { ThumbnailLoader } from "./thumbnail-queue";
import type {
  ThumbnailBatchResult,
  ThumbnailTransport,
} from "./thumbnail-transport";

const settle = async () => {
  for (let round = 0; round < 6; round += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: each round lets the promises of the previous one run
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
};

class FakeClock {
  now = 0;
  readonly delays: number[] = [];
  private timers: { at: number; callback: () => void; id: number }[] = [];
  private next = 0;

  schedule = (callback: () => void, delayMs: number) => {
    this.next += 1;
    const id = this.next;
    this.delays.push(delayMs);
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

function setup(
  answer: (
    call: number,
    ids: readonly string[]
  ) => ThumbnailBatchResult | Promise<ThumbnailBatchResult>,
  cacheBudgetBytes?: number
) {
  const clock = new FakeClock();
  const calls: string[][] = [];
  const cache = new ThumbnailCache({
    ...(cacheBudgetBytes === undefined
      ? {}
      : { budgetBytes: cacheBudgetBytes }),
    createUrl: () => "blob:thumb",
    disk: null,
    now: () => clock.now,
    revokeUrl: () => undefined,
  });
  const signals: AbortSignal[] = [];
  const transport: ThumbnailTransport = ({ ids, signal }) => {
    calls.push([...ids]);
    signals.push(signal);
    return Promise.resolve(answer(calls.length, ids));
  };
  const loader = new ThumbnailLoader({
    cache,
    isOnline: () => true,
    organizationId: "org-1",
    random: () => 0.5,
    schedule: clock.schedule,
    subscribeOnline: () => () => undefined,
    transport,
  });
  return { cache, calls, clock, loader, signals };
}

describe("ThumbnailLoader: a espera cresce até 60 s e para aí", () => {
  it("seis falhas seguidas esperam 2, 4, 8, 16, 32 e 60 s, cada lote com seu prazo de 15 s", async () => {
    const { calls, clock, loader } = setup(() => ({ kind: "failed" }));
    loader.show("a1");
    await settle();
    await clock.advance(100_000);
    loader.show("a2");
    await settle();
    await clock.advance(200_000);

    expect(calls).toHaveLength(6);
    expect(clock.delays).toEqual([
      15_000, 2000, 15_000, 4000, 15_000, 8000, 15_000, 16_000, 15_000, 32_000,
      15_000, 60_000,
    ]);
  });
});

describe("ThumbnailLoader: prazo de um lote", () => {
  it("o pedido só é cancelado depois de 15 s", async () => {
    const { clock, loader, signals } = setup(
      () => new Promise<ThumbnailBatchResult>(() => undefined)
    );
    loader.show("a1");
    await settle();
    await clock.advance(14_999);

    expect(signals.at(-1)?.aborted).toBe(false);

    await clock.advance(1);

    expect(signals.at(-1)?.aborted).toBe(true);
  });
});

describe("ThumbnailLoader: uso de uma miniatura que já está na memória", () => {
  it("mostrar a linha avisa o cache do uso, para o disco saber o que ainda se olha", async () => {
    const { cache, loader } = setup(() => ({ kind: "failed" }));
    cache.store("a1", new Blob(["x"]));
    const used = vi.spyOn(cache, "used");

    loader.show("a1");
    await settle();

    expect(used).toHaveBeenCalledWith("a1");
  });
});

describe("ThumbnailLoader: tentativas de um id que ficou pronto", () => {
  it("depois de duas falhas e um acerto, o id que o cache perdeu e volta a ser pedido ainda tem as 3 tentativas", async () => {
    const blob = () => new Blob(["0123456789"]);
    const { calls, clock, loader } = setup((call, ids) => {
      if (call === 1 || call === 2 || call === 5) {
        return { kind: "failed" };
      }
      return { items: new Map(ids.map((id) => [id, blob()])), kind: "ok" };
    }, 15);
    loader.show("a1");
    await settle();
    await clock.advance(10_000);
    expect(loader.url("a1")).not.toBeNull();
    expect(calls).toHaveLength(3);

    loader.show("a2");
    await settle();
    expect(calls).toHaveLength(4);
    expect(loader.url("a1")).toBeNull();

    loader.show("a1");
    await settle();
    expect(calls).toHaveLength(5);
    await clock.advance(60_000);

    expect(calls).toHaveLength(6);
    expect(calls[5]).toEqual(["a1"]);
  });
});
