import type {
  EntryArtImage,
  EntryArtSet,
} from "@polaris/db/admin-entry-art-repository";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseEntryArtManifest } from "../../web/src/server/routes/entry-art";
import { MANIFEST_KEY, manifestOf, reconcile } from "./entry-art-manifest";
import { MemoryBucket } from "./entry-art-test-support";

/** The public manifest and the cleanup of the platform bucket (ADR 0108), the manifest read by the web's own parser. */

const NOW = Date.UTC(2026, 11, 22, 15);
const HOUR = 60 * 60 * 1000;
const uuid = (n: number) =>
  `0199a0a0-0000-7000-8000-${String(n).padStart(12, "0")}`;
const keys = (n: number, attempt = n) => ({
  largeKey: `entry-art/v1/${uuid(n)}/${uuid(attempt)}-large.jpg`,
  smallKey: `entry-art/v1/${uuid(n)}/${uuid(attempt)}-small.jpg`,
});

function image(n: number, position: number): EntryArtImage {
  const { largeKey, smallKey } = keys(n);
  const file = { bytes: 1000, sha256: "0".repeat(64) };
  return {
    createdAt: "2026-12-22T15:00:00.000Z",
    focus: "top",
    id: uuid(n),
    large: { ...file, height: 1500, key: largeKey, width: 1200 },
    position,
    small: { ...file, height: 1000, key: smallKey, width: 800 },
  };
}

const set = (
  version: number,
  images: EntryArtImage[] = [],
  pendingCleanup: EntryArtSet["pendingCleanup"] = []
): EntryArtSet => ({ images, pendingCleanup, version });

let now = NOW;
let bucket: MemoryBucket;
const markDeleted = vi.fn((_id: string) => Promise.resolve());
const report = vi.fn();
const readAgain = vi.fn<() => Promise<EntryArtSet>>();
const options = { markDeleted, now: NOW, readAgain, report };
const published = () =>
  JSON.parse(String(bucket.objects.get(MANIFEST_KEY)?.value ?? "null"));

beforeEach(() => {
  now = NOW;
  bucket = new MemoryBucket(() => now);
  markDeleted.mockReset().mockResolvedValue(undefined);
  readAgain.mockReset().mockRejectedValue(new Error("not expected"));
  report.mockReset();
});

describe("the manifest", () => {
  it.each([0, 1, 2, 3])(
    "of %i pictures is accepted whole by the reader of the web Worker",
    (count) => {
      const images = Array.from({ length: count }, (_, n) => image(n + 1, n));
      const written = JSON.parse(JSON.stringify(manifestOf(set(7, images))));
      const read = parseEntryArtManifest(written);
      expect(read).toEqual(written);
      expect(read?.images.map(({ id }) => id)).toEqual(
        images.map(({ id }) => id)
      );
    }
  );

  it("never names a fourth picture, even while one is on its way out", () => {
    const images = [1, 2, 3, 4].map((n) => image(n, n - 1));
    expect(manifestOf(set(1, images)).images).toHaveLength(3);
  });

  it("is published with its version, and not written again for the same set", async () => {
    const put = vi.spyOn(bucket, "put");
    expect(await reconcile(bucket, set(1, [image(1, 0)]), options)).toBe(true);
    expect(published()).toMatchObject({ version: 1 });
    expect(await reconcile(bucket, set(1, [image(1, 0)]), options)).toBe(true);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("of an older set does not replace a newer one, which already has the change", async () => {
    await reconcile(bucket, set(5, [image(5, 0)]), options);
    readAgain.mockResolvedValue(set(5, [image(5, 0)]));
    expect(await reconcile(bucket, set(4), options)).toBe(true);
    expect(published().version).toBe(5);
  });

  it("ahead of the database itself (a restore) is not said published, and nothing is deleted", async () => {
    await reconcile(bucket, set(9, [image(5, 0)]), options);
    const removed = [{ id: uuid(5), ...keys(5) }];
    readAgain.mockResolvedValue(set(4, [], removed));
    expect(await reconcile(bucket, set(4, [], removed), options)).toBe(false);
    expect(published().version).toBe(9);
    expect(bucket.deleted).toEqual([]);
    expect(report).toHaveBeenCalledWith("entry_art_manifest_not_published", {
      reason: "ahead",
    });
  });

  it("of an older set loses even when the newer one lands between its read and its write", async () => {
    await reconcile(bucket, set(1), options);
    const { head } = bucket;
    const raced = vi
      .spyOn(bucket, "head")
      .mockImplementationOnce(async (key) => {
        const before = await head(key);
        await reconcile(bucket, set(3, [image(3, 0)]), options);
        return before;
      });
    readAgain.mockResolvedValue(set(3, [image(3, 0)]));
    expect(await reconcile(bucket, set(2), options)).toBe(true);
    expect(raced.mock.calls.length).toBeGreaterThan(2);
    expect(published().version).toBe(3);
  });

  it("of an older set loses the same way when there was none before", async () => {
    const { head } = bucket;
    vi.spyOn(bucket, "head").mockImplementationOnce(async (key) => {
      const before = await head(key);
      await reconcile(bucket, set(2), options);
      return before;
    });
    readAgain.mockResolvedValue(set(2));
    expect(await reconcile(bucket, set(1), options)).toBe(true);
    expect(published().version).toBe(2);
  });

  it.each([undefined, "", "abc", "-1", "1e9"])(
    "replaces one whose version cannot be read (%s)",
    async (version) => {
      await bucket.put(MANIFEST_KEY, "{", {
        ...(version === undefined ? {} : { customMetadata: { version } }),
        httpMetadata: { contentType: "application/json" },
      });
      expect(await reconcile(bucket, set(1), options)).toBe(true);
      expect(published().version).toBe(1);
    }
  );

  it("that cannot be written is said not published, and the next request publishes it", async () => {
    vi.spyOn(bucket, "put").mockRejectedValueOnce(new Error("r2 down"));
    expect(await reconcile(bucket, set(2), options)).toBe(false);
    expect(report).toHaveBeenCalledWith("entry_art_manifest_not_published", {
      errorClass: "Error",
    });
    expect(await reconcile(bucket, set(2), options)).toBe(true);
    expect(published().version).toBe(2);
  });

  it("gives up after three lost races and says so", async () => {
    const put = vi.spyOn(bucket, "put").mockResolvedValue(null);
    expect(await reconcile(bucket, set(2), options)).toBe(false);
    expect(put).toHaveBeenCalledTimes(3);
    expect(report).toHaveBeenCalledWith("entry_art_manifest_not_published", {
      reason: "contended",
    });
  });
});

describe("the cleanup", () => {
  const pending = (...ids: number[]) =>
    ids.map((n) => ({ id: uuid(n), ...keys(n) }));
  async function put(...names: string[]) {
    const httpMetadata = { contentType: "image/jpeg" };
    await Promise.all(
      names.map((key) => bucket.put(key, "x", { httpMetadata }))
    );
  }

  it("publishes first, then deletes the two objects of a removed picture, then marks it", async () => {
    const order: string[] = [];
    const { largeKey, smallKey } = keys(1);
    await put(largeKey, smallKey);
    const { delete: remove, put: write } = bucket;
    vi.spyOn(bucket, "put").mockImplementation((...args) => {
      order.push("manifest");
      return write(...args);
    });
    vi.spyOn(bucket, "delete").mockImplementation((names) => {
      order.push("delete");
      return remove(names);
    });
    markDeleted.mockImplementation(() => {
      order.push("mark");
      return Promise.resolve();
    });
    await reconcile(bucket, set(2, [], pending(1)), options);
    expect(order).toEqual(["manifest", "delete", "mark"]);
    expect(bucket.deleted).toEqual([largeKey, smallKey]);
    expect(markDeleted).toHaveBeenCalledWith(uuid(1));
  });

  it("deletes nothing while the manifest is not published", async () => {
    vi.spyOn(bucket, "put").mockRejectedValue(new Error("r2 down"));
    await reconcile(bucket, set(2, [], pending(1)), options);
    expect(bucket.deleted).toEqual([]);
    expect(markDeleted).not.toHaveBeenCalled();
  });

  it("does not mark a picture whose objects could not be deleted, and does not fail the request", async () => {
    vi.spyOn(bucket, "delete").mockRejectedValue(new Error("r2 down"));
    expect(await reconcile(bucket, set(2, [], pending(1)), options)).toBe(true);
    expect(markDeleted).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith("entry_art_cleanup_failed", {
      errorClass: "Error",
    });
  });

  it("deletes at most ten objects per request, the removed pictures before the orphans", async () => {
    const orphans = [21, 22, 23].flatMap((n) => Object.values(keys(n)));
    await put(...orphans);
    const later = { ...options, now: NOW + 2 * HOUR };
    await reconcile(bucket, set(2, [], pending(1, 2, 3, 4, 5, 6)), later);
    expect(bucket.deleted).toHaveLength(10);
    expect(markDeleted).toHaveBeenCalledTimes(5);
    bucket.deleted.length = 0;
    await reconcile(bucket, set(2, [], pending(6, 7, 8)), later);
    expect(bucket.deleted).toHaveLength(10);
    expect(bucket.deleted.slice(6).every((key) => orphans.includes(key))).toBe(
      true
    );
  });

  it("sweeps only orphans older than an hour: never an object in use, a recent one, the manifest or another name", async () => {
    const used = Object.values(keys(1));
    const orphan = Object.values(keys(1, 9));
    const strange = "entry-art/v1/leia-me.txt";
    await put(...used, ...orphan, strange);
    now = NOW + HOUR;
    const recent = Object.values(keys(2));
    await put(...recent);
    const at = (time: number) => ({ ...options, now: time });
    await reconcile(bucket, set(1, [image(1, 0)]), at(NOW + HOUR));
    expect(bucket.deleted).toEqual([]);
    await reconcile(bucket, set(1, [image(1, 0)]), at(NOW + HOUR + 1));
    expect(bucket.deleted.sort()).toEqual(orphan.sort());
    expect([...bucket.objects.keys()].sort()).toEqual(
      [...used, ...recent, strange, MANIFEST_KEY].sort()
    );
  });
});
