import { env } from "cloudflare:workers";
import type { EntryArtSet } from "@polaris/db/admin-entry-art-repository";
import { beforeEach, describe, expect, it } from "vitest";
import {
  MANIFEST_KEY,
  type PlatformAssetsBucket,
  reconcile,
} from "./entry-art-manifest";

/** The manifest's conditional write on the R2 of workerd: what the bucket in memory of the other tests imitates. */

const bucket: PlatformAssetsBucket = env.PLATFORM_ASSETS;
let newest = 0;
const reports: unknown[][] = [];
const options = {
  markDeleted: () => Promise.resolve(),
  now: 0,
  // the database is always at the newest version of the test
  readAgain: () => Promise.resolve(set(newest)),
  report: (...entry: unknown[]) => {
    reports.push(entry);
  },
};
const set = (version: number): EntryArtSet => ({
  images: [],
  pendingCleanup: [],
  version,
});
const publishedVersion = async () => {
  const object = await env.PLATFORM_ASSETS.get(MANIFEST_KEY);
  return ((await object?.json()) as { version: number } | undefined)?.version;
};

describe("the public manifest in R2", () => {
  beforeEach(async () => {
    reports.length = 0;
    newest = 0;
    await env.PLATFORM_ASSETS.delete(MANIFEST_KEY);
  });

  it("is written when there is none, moves forward and never back", async () => {
    for (const version of [1, 3, 2, 3, 4]) {
      newest = Math.max(newest, version);
      // biome-ignore lint/performance/noAwaitInLoops: the order is the case
      expect(await reconcile(bucket, set(version), options)).toBe(true);
    }
    expect(await publishedVersion()).toBe(4);
    expect(reports).toEqual([]);
    const object = await env.PLATFORM_ASSETS.head(MANIFEST_KEY);
    expect(object?.httpMetadata?.contentType).toBe("application/json");
  });

  it.each([
    ["no manifest", false],
    ["an older manifest", true],
  ])(
    "loses its write, from %s, to a newer one that landed first",
    async (_name, before) => {
      if (before) {
        await reconcile(bucket, set(1), options);
      }
      let raced = false;
      const slow: PlatformAssetsBucket = {
        delete: (keys) => bucket.delete(keys),
        get: (key) => bucket.get(key),
        head: async (key) => {
          const found = await bucket.head(key);
          if (!raced) {
            raced = true;
            newest = 9;
            await reconcile(bucket, set(9), options);
          }
          return found;
        },
        list: (input) => bucket.list(input),
        put: (...args) => bucket.put(...args),
      };
      expect(await reconcile(slow, set(5), options)).toBe(true);
      expect(await publishedVersion()).toBe(9);
      expect(reports).toEqual([]);
    }
  );
});
