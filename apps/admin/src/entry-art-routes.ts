import {
  type AddedEntryArt,
  type EntryArtFocus,
  EntryArtRefusedError,
  type EntryArtRefusal,
  type EntryArtSet,
  type NewEntryArt,
} from "@polaris/db/admin-entry-art-repository";
import {
  hasPlatformCapability,
  type PlatformCapability,
} from "@polaris/domain/admin/platform-capabilities";
import { describeError } from "@polaris/observability/wide-event";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import type { AdminBindings, AdminEnv } from "./app";
import {
  EntryArtImageError,
  MAX_JPEG_BYTES,
  type SanitizedJpeg,
  sanitizeJpeg,
} from "./entry-art-jpeg";
import {
  MAX_ENTRY_ART,
  type PlatformAssetsBucket,
  reconcile,
} from "./entry-art-manifest";
import { fromThisSite, readBody, sameOrigin, UUID } from "./route-guards";

/**
 * The pictures of the entry screen, for the operator (ADR 0108, ADR 0070 amended): list, preview, send, order and
 * remove. Reading asks for `platform:read`; every change asks for `platform_content:manage` and this origin. The
 * operator comes from the verified login. A send is a multipart request with the two files the browser prepared
 * (`large` and `small`) and the framing (`focus`), under the id of `X-Entry-Art-Id`; both files are rebuilt here and
 * their sizes and digests are the server's. The order of a change is the database, the manifest and then the bucket's
 * cleanup, so `published: false` says the change is made and the public list is still the one before; the next read of
 * the list publishes it.
 */

/** The commands of the database over one connection of the request. */
export interface EntryArtStore {
  add: (principalId: string, picture: NewEntryArt) => Promise<AddedEntryArt>;
  list: (principalId: string) => Promise<EntryArtSet>;
  markObjectDeleted: (principalId: string, id: string) => Promise<void>;
  remove: (
    principalId: string,
    id: string,
    expectedVersion: number
  ) => Promise<number>;
  reorder: (
    principalId: string,
    ids: readonly string[],
    expectedVersion: number
  ) => Promise<number>;
}

export interface EntryArtDependencies {
  run: <T>(
    bindings: AdminBindings,
    operation: (store: EntryArtStore) => Promise<T>
  ) => Promise<T>;
}

type Report = (event: string, fields?: Record<string, string>) => void;

/** One request at work: its store, its bucket and its operator. */
interface Work {
  bucket: PlatformAssetsBucket;
  /**
   * Whether the operator may change the set: only then does a picture left over the limit leave it. The cleanup of the
   * bucket does not ask: a read by one who may not can still publish the manifest, delete the objects of removed
   * pictures (marking them so in the database) and delete old orphans.
   */
  manages: boolean;
  principalId: string;
  report: Report;
  store: EntryArtStore;
}

const MAX_REQUEST_BYTES = 2 * MAX_JPEG_BYTES;
const FOCUS_VALUES: readonly string[] = [
  "center",
  "top",
  "bottom",
  "left",
  "right",
] satisfies EntryArtFocus[];
const FIELDS = ["focus", "large", "small"] as const;
const VERSION = /^\d{1,15}$/;
/** More ids than any set can have are not an order. */
const MAX_ORDER_IDS = 20;
/** How often the removal over the limit is tried again when other commands change the set in between. */
const COMPENSATION_ATTEMPTS = 10;
/** A picture over the limit for longer than this was left by a send that died before taking it out. */
const ABANDONED_AFTER_MS = 60_000;
const IMAGE_PATH = /^\/api\/entry-art\/[^/]+\/image$/;

const REFUSAL_STATUS = {
  entry_art_conflict: 409,
  entry_art_invalid_order: 422,
  entry_art_limit: 409,
  entry_art_not_found: 404,
  entry_art_stale: 409,
} as const satisfies Record<EntryArtRefusal, number>;

/** A request that is not a send: 400 for its shape, 413 for its size. */
class UploadRefusedError extends Error {
  readonly status: 400 | 413;

  constructor(status: 400 | 413) {
    super("entry_art_upload_refused");
    this.name = "UploadRefusedError";
    this.status = status;
  }
}

class BucketUnavailableError extends Error {
  constructor(options: ErrorOptions) {
    super("entry_art_bucket_unavailable", options);
    this.name = "BucketUnavailableError";
  }
}

/** The path of the preview, whose answer carries image bytes and so the policy with `sandbox`. */
export function isEntryArtImagePath(path: string): boolean {
  return IMAGE_PATH.test(path);
}

function bucketOf(context: Context<AdminEnv>): PlatformAssetsBucket {
  const bucket = context.env.PLATFORM_ASSETS;
  if (!bucket) {
    throw new Error("admin_not_configured");
  }
  return bucket;
}

/** The body, counted while it is read: past the ceiling it stops, whatever `Content-Length` said or did not say. */
async function readCapped(request: Request): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_REQUEST_BYTES) {
    throw new UploadRefusedError(413);
  }
  const reader = request.body?.getReader();
  if (!reader) {
    throw new UploadRefusedError(400);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    // biome-ignore lint/performance/noAwaitInLoops: a body is read chunk by chunk, to stop at the ceiling
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > MAX_REQUEST_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new UploadRefusedError(413);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

async function fileOf(part: unknown): Promise<Uint8Array> {
  if (typeof part !== "object" || part === null) {
    throw new UploadRefusedError(400);
  }
  const file = part as Blob;
  if (file.size > MAX_JPEG_BYTES) {
    throw new UploadRefusedError(413);
  }
  return new Uint8Array(await file.arrayBuffer());
}

interface Upload {
  focus: EntryArtFocus;
  large: Uint8Array;
  small: Uint8Array;
}

async function readUpload(request: Request): Promise<Upload> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("multipart/form-data")) {
    throw new UploadRefusedError(400);
  }
  const body = await readCapped(request);
  const form = await new Response(body, { headers: { "content-type": type } })
    .formData()
    .catch(() => {
      throw new UploadRefusedError(400);
    });
  const names = [...form.keys()].sort();
  const focus = form.get("focus");
  if (
    names.join() !== FIELDS.join() ||
    typeof focus !== "string" ||
    !FOCUS_VALUES.includes(focus)
  ) {
    throw new UploadRefusedError(400);
  }
  return {
    focus: focus as EntryArtFocus,
    large: await fileOf(form.get("large")),
    small: await fileOf(form.get("small")),
  };
}

function reconcileWith(
  { bucket, principalId, report, store }: Work,
  set: EntryArtSet
): Promise<boolean> {
  return reconcile(bucket, set, {
    markDeleted: (id) => store.markObjectDeleted(principalId, id),
    now: Date.now(),
    readAgain: () => store.list(principalId),
    report,
  });
}

/** The picture that entered last, by the clock of the database: an order moves the positions, never this. */
function newestOf({
  images,
}: EntryArtSet): EntryArtSet["images"][number] | null {
  return images.reduce<EntryArtSet["images"][number] | null>(
    (newest, image) =>
      newest && Date.parse(newest.createdAt) >= Date.parse(image.createdAt)
        ? newest
        : image,
    null
  );
}

/**
 * Finishes the compensation of a send that died in the middle (`keepLimit`): the newest picture over the limit leaves.
 * One still on its way is left to its own request. What fails is reported and tried again by the next request.
 */
async function withinLimit(work: Work, set: EntryArtSet): Promise<EntryArtSet> {
  const newest = newestOf(set);
  if (
    !work.manages ||
    newest === null ||
    set.images.length <= MAX_ENTRY_ART ||
    Date.now() - Date.parse(newest.createdAt) < ABANDONED_AFTER_MS
  ) {
    return set;
  }
  try {
    await work.store.remove(work.principalId, newest.id, set.version);
    return await withinLimit(work, await work.store.list(work.principalId));
  } catch (error: unknown) {
    work.report("entry_art_limit_not_restored", describeError(error));
    return set;
  }
}

/** Brings the bucket to what the database has now. After a commit, so it never fails the request. */
async function settle(work: Work): Promise<boolean> {
  let set: EntryArtSet;
  try {
    set = await withinLimit(work, await work.store.list(work.principalId));
  } catch (error: unknown) {
    work.report("entry_art_manifest_not_published", describeError(error));
    return false;
  }
  return await reconcileWith(work, set);
}

/** The objects of this attempt, which no row names: the sweep of the orphans takes what is left here. */
async function discard(
  { bucket, report }: Work,
  { large, small }: NewEntryArt
): Promise<void> {
  await bucket.delete([large.key, small.key]).catch((error: unknown) => {
    report("entry_art_cleanup_failed", describeError(error));
  });
}

async function putFiles(
  work: Work,
  picture: NewEntryArt,
  files: { large: SanitizedJpeg; small: SanitizedJpeg }
): Promise<void> {
  const httpMetadata = { contentType: "image/jpeg" };
  const written = await Promise.allSettled([
    work.bucket.put(picture.large.key, files.large.bytes, { httpMetadata }),
    work.bucket.put(picture.small.key, files.small.bytes, { httpMetadata }),
  ]);
  const failed = written.find((result) => result.status === "rejected");
  if (failed) {
    await discard(work, picture);
    throw new BucketUnavailableError({ cause: failed.reason });
  }
}

/**
 * Keeps the set at the limit of the product when two sends passed the check together: the picture that landed over it
 * is removed, by its own request. It decides by how many are active in the version it removes from, so every request
 * over the limit either takes its own picture out or saw the set back within it, and no third picture is lost.
 * Returns the version in which the picture stands, or null when it was removed.
 */
async function keepLimit(
  { principalId, store }: Work,
  id: string,
  added: { over: boolean; version: number }
): Promise<number | null> {
  let { over, version } = added;
  for (let attempt = 0; attempt < COMPENSATION_ATTEMPTS; attempt += 1) {
    if (!over) {
      return version;
    }
    try {
      // biome-ignore lint/performance/noAwaitInLoops: each attempt needs the version the one before left
      await store.remove(principalId, id, version);
      return null;
    } catch (error: unknown) {
      if (
        !(
          error instanceof EntryArtRefusedError &&
          error.code === "entry_art_stale"
        )
      ) {
        throw error;
      }
    }
    const set = await store.list(principalId);
    if (!set.images.some((image) => image.id === id)) {
      return null;
    }
    ({ version } = set);
    over = set.images.length > MAX_ENTRY_ART;
  }
  throw new Error("entry_art_limit_not_kept");
}

/** Adds the picture, or finds it there when the same send is repeated. */
async function addPicture(
  work: Work,
  id: string,
  focus: EntryArtFocus,
  files: { large: SanitizedJpeg; small: SanitizedJpeg }
): Promise<{ over: boolean; version: number }> {
  const before = await work.store.list(work.principalId);
  const existing = before.images.find((image) => image.id === id);
  if (existing) {
    if (
      existing.large.sha256 !== files.large.sha256 ||
      existing.small.sha256 !== files.small.sha256
    ) {
      throw new EntryArtRefusedError("entry_art_conflict");
    }
    // repeated after the first answer was lost: over the limit only if this is the one that took the set there
    return {
      over: before.images.length > MAX_ENTRY_ART && newestOf(before)?.id === id,
      version: before.version,
    };
  }
  if (before.images.length >= MAX_ENTRY_ART) {
    throw new EntryArtRefusedError("entry_art_limit");
  }
  const prefix = `entry-art/v1/${id}/${crypto.randomUUID()}`;
  const describe = (
    { bytes, height, sha256, width }: SanitizedJpeg,
    size: "large" | "small"
  ) => ({
    bytes: bytes.length,
    height,
    key: `${prefix}-${size}.jpg`,
    sha256,
    width,
  });
  const picture: NewEntryArt = {
    focus,
    id,
    large: describe(files.large, "large"),
    small: describe(files.small, "small"),
  };
  await putFiles(work, picture, files);
  let added: AddedEntryArt;
  try {
    added = await work.store.add(work.principalId, picture);
  } catch (error: unknown) {
    // only a refusal is known not to have written: any other failure may have committed, and the objects stay
    if (error instanceof EntryArtRefusedError) {
      await discard(work, picture);
    }
    throw error;
  }
  if (added.replay) {
    await discard(work, picture);
  }
  if (added.position === null) {
    throw new EntryArtRefusedError("entry_art_conflict");
  }
  return { over: added.position >= MAX_ENTRY_ART, version: added.version };
}

function parseVersion(value: unknown): number | null {
  return typeof value === "string" && VERSION.test(value)
    ? Number(value)
    : null;
}

export function entryArtRoutes(
  dependencies: EntryArtDependencies,
  requireCapability: (
    capability: PlatformCapability
  ) => MiddlewareHandler<AdminEnv>,
  report: Report
) {
  const routes = new Hono<AdminEnv>();
  routes.use("*", sameOrigin);

  /** Runs one request over its connection and its bucket; without the bucket nothing is written anywhere. */
  function work<T>(
    context: Context<AdminEnv>,
    operation: (request: Work) => Promise<T>
  ): Promise<T> {
    const bucket = bucketOf(context);
    const { id: principalId, role } = context.get("principal");
    const manages = hasPlatformCapability(role, "platform_content:manage");
    return dependencies.run(context.env, (database) =>
      operation({ bucket, manages, principalId, report, store: database })
    );
  }

  routes.onError((error, context) => {
    if (error instanceof EntryArtRefusedError) {
      return context.json({ error: error.code }, REFUSAL_STATUS[error.code]);
    }
    if (error instanceof EntryArtImageError) {
      return context.json(
        { error: "entry_art_invalid_image", reason: error.reason },
        422
      );
    }
    if (error instanceof UploadRefusedError) {
      return error.status === 413
        ? context.json({ error: "entry_art_too_large" }, 413)
        : context.json({ error: "invalid_request" }, 400);
    }
    if (error instanceof BucketUnavailableError) {
      report("entry_art_bucket_unavailable", describeError(error.cause));
      return context.json({ error: "unavailable" }, 503);
    }
    if (error instanceof Error && error.message === "admin_not_configured") {
      report("admin_not_configured");
      return context.json({ error: "admin_not_configured" }, 503);
    }
    report("admin_error", describeError(error));
    return context.json({ error: "internal_error" }, 500);
  });

  routes.get(
    "/entry-art",
    requireCapability("platform:read"),
    async (context) => {
      // this read brings the bucket up to date: another origin, even of the same site, must not set it off
      if (!fromThisSite(context)) {
        return context.json({ error: "forbidden" }, 403);
      }
      return await work(context, async (request) => {
        const set = await withinLimit(
          request,
          await request.store.list(request.principalId)
        );
        const published = await reconcileWith(request, set);
        const sizeOf = (file: {
          bytes: number;
          height: number;
          width: number;
        }) => ({
          bytes: file.bytes,
          height: file.height,
          width: file.width,
        });
        return context.json({
          images: set.images.map((image) => ({
            createdAt: image.createdAt,
            focus: image.focus,
            id: image.id,
            large: sizeOf(image.large),
            position: image.position,
            small: sizeOf(image.small),
          })),
          limit: MAX_ENTRY_ART,
          published,
          version: set.version,
        });
      });
    }
  );

  // the small file: it is a preview in a list, and the browser of the operator made it from the same picture
  routes.get(
    "/entry-art/:id/image",
    requireCapability("platform:read"),
    async (context) => {
      const id = (context.req.param("id") ?? "").toLowerCase();
      if (!UUID.test(id)) {
        return context.json({ error: "not_found" }, 404);
      }
      const bucket = bucketOf(context);
      const { images } = await dependencies.run(context.env, (database) =>
        database.list(context.get("principal").id)
      );
      const image = images.find((item) => item.id === id);
      const object = image
        ? await bucket.get(image.small.key).catch((cause: unknown) => {
            throw new BucketUnavailableError({ cause });
          })
        : null;
      return object === null
        ? context.json({ error: "not_found" }, 404)
        : context.body(object.body, 200, { "Content-Type": "image/jpeg" });
    }
  );

  routes.post(
    "/entry-art",
    requireCapability("platform_content:manage"),
    async (context) => {
      const id = (context.req.header("x-entry-art-id") ?? "").toLowerCase();
      if (!UUID.test(id)) {
        return context.json({ error: "invalid_request" }, 400);
      }
      bucketOf(context);
      const upload = await readUpload(context.req.raw);
      const files = {
        large: await sanitizeJpeg(upload.large, "large"),
        small: await sanitizeJpeg(upload.small, "small"),
      };
      // the header written here can be longer than the one left behind
      if (
        files.large.bytes.length > MAX_JPEG_BYTES ||
        files.small.bytes.length > MAX_JPEG_BYTES
      ) {
        throw new UploadRefusedError(413);
      }
      return await work(context, async (request) => {
        const added = await addPicture(request, id, upload.focus, files);
        const version = await keepLimit(request, id, added);
        const published = await settle(request);
        if (version === null) {
          throw new EntryArtRefusedError("entry_art_limit");
        }
        return context.json({ id, published, version }, 201);
      });
    }
  );

  routes.post(
    "/entry-art/order",
    requireCapability("platform_content:manage"),
    async (context) => {
      const body = await readBody(context);
      const ids = body?.ids;
      const expectedVersion = body?.expectedVersion;
      if (
        !Array.isArray(ids) ||
        ids.length > MAX_ORDER_IDS ||
        !ids.every((id) => typeof id === "string" && UUID.test(id)) ||
        typeof expectedVersion !== "number" ||
        !Number.isSafeInteger(expectedVersion) ||
        expectedVersion < 0
      ) {
        return context.json({ error: "invalid_request" }, 400);
      }
      return await work(context, async (request) => {
        const version = await request.store.reorder(
          request.principalId,
          ids.map((id: string) => id.toLowerCase()),
          expectedVersion
        );
        return context.json({ published: await settle(request), version });
      });
    }
  );

  routes.delete(
    "/entry-art/:id",
    requireCapability("platform_content:manage"),
    async (context) => {
      const id = (context.req.param("id") ?? "").toLowerCase();
      if (!UUID.test(id)) {
        return context.json({ error: "not_found" }, 404);
      }
      const expectedVersion = parseVersion(
        context.req.query("expectedVersion")
      );
      if (expectedVersion === null) {
        return context.json({ error: "invalid_request" }, 400);
      }
      return await work(context, async (request) => {
        const version = await request.store.remove(
          request.principalId,
          id,
          expectedVersion
        );
        return context.json({ published: await settle(request), version });
      });
    }
  );

  return routes;
}
