import type {
  EntryArtFile,
  EntryArtImage,
  EntryArtSet,
} from "@polaris/db/admin-entry-art-repository";
import { describeError } from "@polaris/observability/wide-event";

/**
 * The platform bucket as the Admin writes it (ADR 0108): the public manifest, which is the projection of the database
 * the web Worker reads, and the cleanup of the objects no picture uses. The database is the truth: everything here can
 * fail after a commit and is tried again by the next request that reaches `reconcile`.
 */

/** The limit of the product. The database has a ceiling of its own, five, as a safety net. */
export const MAX_ENTRY_ART = 3;
export const MANIFEST_KEY = "entry-art/v1/manifest.json";

const PREFIX = "entry-art/v1/";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const OBJECT_KEY = new RegExp(
  `^${PREFIX}${UUID}/${UUID}-(?:large|small)\\.jpg$`
);
const VERSION = /^\d{1,15}$/;
/** Objects deleted by one request, at most. */
const MAX_DELETES = 10;
const FILES_PER_PICTURE = 2;
/** An object younger than this may belong to a send still on its way to the database. */
const ORPHAN_AGE_MS = 60 * 60 * 1000;
const PUBLISH_ATTEMPTS = 3;

/** What the Admin uses of the R2 binding. */
export interface PlatformAssetsBucket {
  delete: (keys: string[]) => Promise<void>;
  get: (key: string) => Promise<{ body: ReadableStream } | null>;
  head: (key: string) => Promise<{
    customMetadata?: Record<string, string>;
    etag: string;
  } | null>;
  list: (options: { limit: number; prefix: string }) => Promise<{
    objects: { key: string; uploaded: Date }[];
  }>;
  /** Null when `onlyIf` does not hold. */
  put: (
    key: string,
    value: string | Uint8Array<ArrayBuffer>,
    options: {
      customMetadata?: Record<string, string>;
      httpMetadata: { contentType: string };
      onlyIf?: { etagDoesNotMatch: string } | { etagMatches: string };
    }
  ) => Promise<object | null>;
}

export interface ReconcileOptions {
  markDeleted: (id: string) => Promise<void>;
  now: number;
  /** The set the database has now. */
  readAgain: () => Promise<EntryArtSet>;
  report: (event: string, fields?: Record<string, string>) => void;
}

const publicFile = ({ height, key, width }: EntryArtFile) => ({
  height,
  key,
  width,
});

/** The manifest of a set, with exactly the fields the strict reader of the web Worker accepts. */
export function manifestOf({ images, version }: EntryArtSet) {
  return {
    images: images
      .slice(0, MAX_ENTRY_ART)
      .map(({ focus, id, large, small }: EntryArtImage) => ({
        focus,
        id,
        large: publicFile(large),
        small: publicFile(small),
      })),
    version,
  };
}

/**
 * Publishes the set and returns the one that is public, or null when it could not. The write holds only over the
 * manifest just read (its etag, or none), so of two requests the older set never lands on top of the newer. A manifest
 * ahead of the set means another command finished meanwhile, and the database is read again; one ahead of the database
 * itself was left by a restore: it is reported, and stays until someone deletes it from the bucket.
 */
async function publish(
  bucket: PlatformAssetsBucket,
  first: EntryArtSet,
  { readAgain, report }: ReconcileOptions
): Promise<EntryArtSet | null> {
  let set = first;
  for (let attempt = 0; attempt < PUBLISH_ATTEMPTS; attempt += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: an attempt starts from the manifest that beat the one before
    const current = await bucket.head(MANIFEST_KEY);
    const text = current?.customMetadata?.version ?? "";
    const published = VERSION.test(text) ? Number(text) : -1;
    if (published > set.version) {
      set = await readAgain();
    }
    if (published > set.version) {
      report("entry_art_manifest_not_published", { reason: "ahead" });
      return null;
    }
    if (published === set.version) {
      return set;
    }
    const written = await bucket.put(
      MANIFEST_KEY,
      JSON.stringify(manifestOf(set)),
      {
        customMetadata: { version: String(set.version) },
        httpMetadata: { contentType: "application/json" },
        onlyIf:
          current === null
            ? { etagDoesNotMatch: "*" }
            : { etagMatches: current.etag },
      }
    );
    if (written !== null) {
      return set;
    }
  }
  report("entry_art_manifest_not_published", { reason: "contended" });
  return null;
}

async function cleanUp(
  bucket: PlatformAssetsBucket,
  { images, pendingCleanup }: EntryArtSet,
  { markDeleted, now }: ReconcileOptions
): Promise<void> {
  let left = MAX_DELETES;
  for (const { id, largeKey, smallKey } of pendingCleanup) {
    if (left < FILES_PER_PICTURE) {
      return;
    }
    // biome-ignore lint/performance/noAwaitInLoops: at most five, each marked only after its objects are gone
    await bucket.delete([largeKey, smallKey]);
    await markDeleted(id);
    left -= FILES_PER_PICTURE;
  }
  if (left === 0) {
    return;
  }
  const used = new Set(
    images.flatMap(({ large, small }) => [large.key, small.key])
  );
  const { objects } = await bucket.list({ limit: 1000, prefix: PREFIX });
  const orphans = objects
    .filter(
      ({ key, uploaded }) =>
        OBJECT_KEY.test(key) &&
        !used.has(key) &&
        now - uploaded.getTime() > ORPHAN_AGE_MS
    )
    .slice(0, left)
    .map(({ key }) => key);
  if (orphans.length > 0) {
    await bucket.delete(orphans);
  }
}

/**
 * Brings the bucket to the set the database has, and says whether the public manifest is there. The objects of a removed
 * picture go only after a manifest without it is published. Never throws: what fails here is reported and left for the
 * next request, because the change is already committed.
 */
export async function reconcile(
  bucket: PlatformAssetsBucket,
  set: EntryArtSet,
  options: ReconcileOptions
): Promise<boolean> {
  let published: EntryArtSet | null;
  try {
    published = await publish(bucket, set, options);
  } catch (error: unknown) {
    options.report("entry_art_manifest_not_published", describeError(error));
    return false;
  }
  if (published === null) {
    return false;
  }
  try {
    await cleanUp(bucket, published, options);
  } catch (error: unknown) {
    options.report("entry_art_cleanup_failed", describeError(error));
  }
  return true;
}
