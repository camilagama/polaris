import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ThumbnailCache,
  type ThumbnailDisk,
  thumbnailsToEvict,
} from "./thumbnail-cache";

const START = 1_700_000_000_000;

interface DiskCalls {
  closed: number;
  has: string[][];
  takes: string[];
  touches: string[];
}

function fakeDisk(options: { silent?: boolean } = {}): {
  calls: DiskCalls;
  disk: ThumbnailDisk;
} {
  const calls: DiskCalls = { closed: 0, has: [], takes: [], touches: [] };
  const disk: ThumbnailDisk = {
    close: () => {
      calls.closed += 1;
    },
    has: (ids) => {
      calls.has.push([...ids]);
      return Promise.resolve(new Set<string>());
    },
    take: (id) => {
      calls.takes.push(id);
      return options.silent
        ? new Promise<ArrayBuffer | undefined>(() => undefined)
        : Promise.resolve(new ArrayBuffer(10));
    },
    touch: (id) => {
      calls.touches.push(id);
      return Promise.resolve();
    },
    write: () => Promise.resolve(),
  };
  return { calls, disk };
}

const blobOf = (size: number) =>
  new Blob([new Uint8Array(size)], { type: "image/webp" });

describe("which thumbnails leave when several were used at the same moment", () => {
  it("takes the smaller id first, whatever the order they came in", () => {
    const entries = [
      { assetId: "b", lastUsed: 5, size: 10 },
      { assetId: "c", lastUsed: 5, size: 10 },
      { assetId: "a", lastUsed: 5, size: 10 },
    ];
    expect(thumbnailsToEvict(entries, 20)).toEqual(["a"]);
    expect(thumbnailsToEvict(entries, 10)).toEqual(["a", "b"]);
    expect(thumbnailsToEvict([...entries].reverse(), 10)).toEqual(["a", "b"]);
  });
});

describe("a disk that never answers", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      now: START,
      toFake: ["Date", "setTimeout", "clearTimeout"],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is given up after three seconds: the lookup answers nothing and the disk is closed", async () => {
    const { calls, disk } = fakeDisk({ silent: true });
    const cache = new ThumbnailCache({
      disk: Promise.resolve(disk),
      now: () => Date.now(),
    });
    let settled: string | null | undefined;
    cache
      .lookup("a")
      .then((url) => {
        settled = url;
      })
      .catch(() => undefined);
    await vi.advanceTimersByTimeAsync(2999);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBeNull();
    expect(calls.closed).toBe(1);
    expect(await cache.usesDisk()).toBe(false);
  });
});

describe("the marks of use and the questions to the disk", () => {
  it("does not mark again a thumbnail that the same lookup just took from the disk", async () => {
    const { calls, disk } = fakeDisk();
    const cache = new ThumbnailCache({
      createUrl: () => "blob:1",
      disk: Promise.resolve(disk),
      now: () => START,
    });
    expect(await cache.lookup("a")).toBe("blob:1");
    expect(await cache.lookup("a")).toBe("blob:1");
    expect(calls.takes).toEqual(["a"]);
    expect(calls.touches).toEqual([]);
  });

  it("asks the disk only about the ids that are not in memory", async () => {
    const { calls, disk } = fakeDisk();
    const cache = new ThumbnailCache({
      createUrl: () => "blob:1",
      disk: Promise.resolve(disk),
      now: () => START,
    });
    cache.store("a", blobOf(10));
    await cache.flush();
    const known = await cache.known(["a", "b", "c"]);
    expect([...known]).toEqual(["a"]);
    expect(calls.has).toEqual([["b", "c"]]);
  });
});

describe("a thumbnail larger than the whole budget", () => {
  it("stays in memory with its URL alive, and what was there before is let go", () => {
    const revoked: string[] = [];
    let made = 0;
    const cache = new ThumbnailCache({
      budgetBytes: 100,
      createUrl: () => {
        made += 1;
        return `blob:${made}`;
      },
      disk: null,
      now: () => START,
      revokeUrl: (gone) => revoked.push(gone),
    });
    cache.store("small", blobOf(50));
    const url = cache.store("big", blobOf(300));
    expect(url).toBe("blob:2");
    expect(cache.inMemory("big")).toBe(true);
    expect(cache.inMemory("small")).toBe(false);
    expect(revoked).toEqual(["blob:1"]);
  });
});
