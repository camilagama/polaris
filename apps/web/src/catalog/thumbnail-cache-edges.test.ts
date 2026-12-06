import { describe, expect, it } from "vitest";
import { ThumbnailCache, type ThumbnailDisk } from "./thumbnail-cache";

/**
 * The edges of the cache of thumbnails that its sibling test leaves loose: the minute between two marks of use
 * read on a clock that is not near zero, and a disk that answers after the cache was let go. The disk is in memory,
 * with a record of the calls.
 */
const MINUTE_MS = 60_000;
/** A clock like the real one: milliseconds since 1970, far from zero. */
const START = 1_700_000_000_000;

class RecordingDisk implements ThumbnailDisk {
  readonly calls: string[] = [];

  close() {
    this.calls.push("close");
  }

  has() {
    this.calls.push("has");
    return Promise.resolve(new Set<string>());
  }

  take() {
    this.calls.push("take");
    return Promise.resolve(new ArrayBuffer(10));
  }

  touch(id: string) {
    this.calls.push(`touch:${id}`);
    return Promise.resolve();
  }

  write() {
    this.calls.push("write");
    return Promise.resolve();
  }
}

const blobOf = (size: number) =>
  new Blob([new Uint8Array(size)], { type: "image/webp" });

function setup(disk: Promise<ThumbnailDisk> | null) {
  const clock = { now: START };
  let made = 0;
  const cache = new ThumbnailCache({
    createUrl: () => {
      made += 1;
      return `blob:${made}`;
    },
    disk,
    now: () => clock.now,
  });
  return { cache, clock };
}

describe("the mark of use on the disk, on a clock far from zero", () => {
  it("is made once a minute for an id, and again exactly one minute after the last mark", async () => {
    const disk = new RecordingDisk();
    const { cache, clock } = setup(Promise.resolve(disk));
    cache.store("a", blobOf(10));
    await cache.flush();
    clock.now = START + MINUTE_MS - 1;
    await cache.used("a");
    expect(disk.calls).toEqual(["write"]);
    clock.now = START + MINUTE_MS;
    await cache.used("a");
    expect(disk.calls).toEqual(["write", "touch:a"]);
    clock.now = START + MINUTE_MS + 30_000;
    await cache.used("a");
    expect(disk.calls).toEqual(["write", "touch:a"]);
  });

  it("counts the minute of each id apart", async () => {
    const disk = new RecordingDisk();
    const { cache, clock } = setup(Promise.resolve(disk));
    cache.store("a", blobOf(10));
    await cache.flush();
    clock.now = START + 30_000;
    await cache.used("b");
    await cache.used("a");
    expect(disk.calls).toEqual(["write", "touch:b"]);
  });
});

describe("a disk that answers after the cache was let go", () => {
  it("is not asked for the thumbnail of a lookup already waiting for it", async () => {
    const disk = new RecordingDisk();
    let open: (value: ThumbnailDisk) => void = () => undefined;
    const pending = new Promise<ThumbnailDisk>((resolve) => {
      open = resolve;
    });
    const { cache } = setup(pending);
    const lookup = cache.lookup("a");
    cache.dispose();
    open(disk);
    const answer = await lookup;
    expect(disk.calls).not.toContain("take");
    expect(answer).toBeNull();
    expect(cache.peek("a")).toBeNull();
  });

  it("does not keep the bytes of a read that was already on the disk when the cache was let go", async () => {
    let started: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => {
      started = resolve;
    });
    let deliver: (bytes: ArrayBuffer) => void = () => undefined;
    class SlowTakeDisk extends RecordingDisk {
      override take() {
        this.calls.push("take");
        started();
        return new Promise<ArrayBuffer>((resolve) => {
          deliver = resolve;
        });
      }
    }
    const disk = new SlowTakeDisk();
    const { cache } = setup(Promise.resolve(disk));
    const lookup = cache.lookup("a");
    await reading;
    cache.dispose();
    deliver(new ArrayBuffer(10));
    const answer = await lookup;
    expect(disk.calls).toContain("take");
    expect(answer).toBeNull();
    expect(cache.peek("a")).toBeNull();
  });
});
