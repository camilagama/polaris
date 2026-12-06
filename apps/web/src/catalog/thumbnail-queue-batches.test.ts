import { MEDIA_THUMBS_MAX_PER_REQUEST } from "@polaris/domain/catalog/media";
import { describe, expect, it } from "vitest";
import { ThumbnailCache, type ThumbnailDisk } from "./thumbnail-cache";
import { ThumbnailLoader } from "./thumbnail-queue";
import type { ThumbnailTransport } from "./thumbnail-transport";

/**
 * How a batch of the thumbnail queue is composed: the rows on screen go first, in the order of the list; the free
 * seats go to the next rows of the list that this device does not have, never to one that is already in the batch,
 * missing, resting or being looked up, and the disk is asked about no more than twice the free seats. The network,
 * the disk and the clock are simulated.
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

const bytes = (id: string) => new Blob([`webp:${id}`], { type: "image/webp" });

const ok = (ids: readonly string[], missing: ReadonlySet<string> = new Set()) =>
  Promise.resolve({
    items: new Map(ids.map((id) => [id, missing.has(id) ? null : bytes(id)])),
    kind: "ok" as const,
  });

/** A disk with the given ids on it; it records what `has` was asked, and `take` never finds anything. */
function diskWith(onDisk: ReadonlySet<string> = new Set()) {
  const asked: string[][] = [];
  const disk: ThumbnailDisk = {
    close: () => undefined,
    has: (ids) => {
      asked.push([...ids]);
      return Promise.resolve(new Set(ids.filter((id) => onDisk.has(id))));
    },
    take: () => Promise.resolve(undefined),
    touch: () => Promise.resolve(),
    write: () => Promise.resolve(),
  };
  return { asked, disk };
}

function setup(
  options: { disk?: ThumbnailDisk; answer?: ThumbnailTransport } = {}
) {
  const clock = new FakeClock();
  const calls: string[][] = [];
  const waiting: (() => void)[] = [];
  let urls = 0;
  const cache = new ThumbnailCache({
    createUrl: () => {
      urls += 1;
      return `blob:thumb-${urls}`;
    },
    disk: options.disk ? Promise.resolve(options.disk) : null,
    now: () => clock.now,
    revokeUrl: () => undefined,
  });
  const transport: ThumbnailTransport = (input) => {
    calls.push([...input.ids]);
    return options.answer
      ? options.answer(input)
      : new Promise((resolve) => {
          waiting.push(() => resolve(ok(input.ids) as never));
        });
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
  return {
    cache,
    calls,
    clock,
    loader,
    /** Answers the oldest batch that is still in flight. */
    release: () => waiting.shift()?.(),
  };
}

const list = (count: number, prefix = "s") =>
  Array.from({ length: count }, (_, index) => `${prefix}${index}`);

describe("ThumbnailLoader: composição do lote", () => {
  it("os ids na tela vão ao lote na ordem da lista, os mais acima primeiro, e os sem posição por último", async () => {
    const { calls, loader, release } = setup();
    loader.setSequence(list(10));
    // z0 keeps a batch in flight, so the rows shown next pile up and go together in the following batches
    loader.show("z0");
    await settle();
    for (const id of ["u0", "s7", "s3", "s9", "s1", "s5", "s0", "s8"]) {
      loader.show(id);
    }
    await settle();
    release();
    await settle();
    expect(calls[1]).toEqual(["s0", "s1", "s3", "s5", "s7"]);
    release();
    await settle();
    expect(calls[2]).toEqual(["s8", "s9", "u0"]);
  });

  it("as linhas seguintes começam depois da última linha na tela, mesmo quando ela já está no aparelho", async () => {
    const { calls, loader, release } = setup();
    loader.setSequence(list(12));
    loader.show("s5");
    await settle();
    release();
    await settle();
    expect(calls[0]).toEqual(["s5", "s6", "s7", "s8", "s9"]);
    loader.show("s0");
    await settle();
    expect(calls[1]).toEqual(["s0", "s10", "s11"]);
  });

  it("uma linha cuja capa não está na lista pede sozinha: não há linha seguinte para completar o lote", async () => {
    const { calls, loader } = setup();
    loader.setSequence(list(10));
    loader.show("z0");
    await settle();
    expect(calls).toEqual([["z0"]]);
  });

  it("pergunta ao disco por no máximo o dobro dos lugares livres, e completa o lote com eles", async () => {
    const { asked, disk } = diskWith();
    const { calls, loader } = setup({ disk });
    loader.setSequence(list(20));
    loader.show("s0");
    await settle();
    const free = MEDIA_THUMBS_MAX_PER_REQUEST - 1;
    expect(asked.at(-1)).toEqual(list(free * 2 + 1).slice(1));
    expect(calls[0]).toEqual(list(MEDIA_THUMBS_MAX_PER_REQUEST));
  });

  it("as linhas que já estão na memória não gastam a janela do dobro: o disco é perguntado sobre as seguintes", async () => {
    const free = MEDIA_THUMBS_MAX_PER_REQUEST - 1;
    const { asked, disk } = diskWith();
    const { cache, calls, loader } = setup({ disk });
    loader.setSequence(list(free * 4));
    for (const id of list(free * 2 + 1).slice(1)) {
      cache.store(id, bytes(id));
    }
    loader.show("s0");
    await settle();
    const next = list(free * 4).slice(free * 2 + 1, free * 4 + 1);
    expect(asked.at(-1)).toEqual(next);
    expect(calls[0]).toEqual(["s0", ...next.slice(0, free)]);
  });

  it("o que o disco já tem sai da conta, e os lugares livres são preenchidos com as linhas seguintes", async () => {
    const { disk } = diskWith(new Set(["s1", "s2", "s3", "s4"]));
    const { calls, loader } = setup({ disk });
    loader.setSequence(list(20));
    loader.show("s0");
    await settle();
    expect(calls[0]).toEqual(["s0", "s5", "s6", "s7", "s8"]);
  });

  it("uma capa que aparece em várias linhas da lista entra uma vez só no lote", async () => {
    const { calls, loader } = setup();
    loader.setSequence(["x1", "y1", "y1", "y1", "y1", "y1", "y1", "y1"]);
    loader.show("x1");
    await settle();
    expect(calls[0]).toEqual(["x1", "y1"]);
  });

  it("um id que o servidor respondeu como missing não volta a completar um lote", async () => {
    const { calls, loader } = setup({
      answer: ({ ids }) => ok(ids, new Set(["m1"])),
    });
    loader.setSequence(["v1", "m1", ...list(8, "c")]);
    const leave = loader.show("m1");
    await settle();
    expect(calls[0]).toEqual(["m1", "c0", "c1", "c2", "c3"]);
    leave();
    loader.show("v1");
    await settle();
    expect(calls[1]).toEqual(["v1", "c4", "c5", "c6", "c7"]);
  });

  it("um id que descansou depois de 3 falhas não volta a completar um lote", async () => {
    let failures = 0;
    const { calls, clock, loader } = setup({
      answer: ({ ids }) => {
        failures += 1;
        return failures <= 3
          ? Promise.resolve({ kind: "failed" as const })
          : ok(ids);
      },
    });
    loader.setSequence(["v1", "r1", ...list(8, "c")]);
    const leave = loader.show("r1");
    await settle();
    await clock.advance(120_000);
    expect(calls).toHaveLength(3);
    leave();
    loader.show("v1");
    await settle();
    expect(calls[3]).toEqual(["v1", "c0", "c1", "c2", "c3"]);
  });

  it("um id cuja consulta ao cache ainda roda não completa o lote", async () => {
    const takes = new Map<string, () => void>();
    const { asked, disk } = diskWith();
    const slow: ThumbnailDisk = {
      ...disk,
      take: (id) =>
        id === "c0"
          ? new Promise((resolve) => {
              takes.set(id, () => resolve(undefined));
            })
          : Promise.resolve(undefined),
    };
    const { calls, loader } = setup({ disk: slow });
    loader.setSequence(["v1", ...list(8, "c")]);
    const leave = loader.show("c0");
    await settle();
    leave();
    loader.show("v1");
    await settle();
    expect(calls[0]).toEqual(["v1", "c1", "c2", "c3", "c4"]);
    expect(asked.at(-1)).not.toContain("c0");
    takes.get("c0")?.();
    await settle();
  });
});
