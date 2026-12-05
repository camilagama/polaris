import { logger } from "@polaris/observability/logger";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { limiterKey } from "../auth/abuse-protection";
import { clientIp } from "../client-ip";
import type { PlatformAssetsBinding, ServerEnv } from "../environment";

/**
 * The pictures of the entry screen (ADR 0108), public, with no session, no organization and no database: the Admin
 * publishes `entry-art/v1/manifest.json` in the platform bucket and these routes read only that manifest.
 *
 * - `GET /api/public/entry-art`: the list, without the object keys. A missing, unreadable or invalid manifest is an
 *   empty list for 60 s, never a 5xx: the screen then shows its own drawing.
 * - `GET /api/public/entry-art/:id/:size`: the `large` or `small` JPEG of an id of the current manifest, whose key
 *   comes from the manifest only (never from the URL). Anything else is a 404 that no cache keeps.
 *
 * The manifest stays 60 s in the memory of the isolate, so a picture taken out of it stops being served within that
 * and the five minutes of the list in the browser. The limit per address has a namespace of its own; over it, or with
 * the limiter failing, the answer is "no pictures" (the empty list or the 404). GET and HEAD only.
 */

export const ENTRY_ART_PATH = "/api/public/entry-art";
export const ENTRY_ART_MANIFEST_KEY = "entry-art/v1/manifest.json";

const LIMITER_SCOPE = "entry-art-ip";
const MANIFEST_TTL_MS = 60_000;
/** A failure of the bucket is retried sooner than a missing or invalid manifest, which only the Admin fixes. */
const FAILURE_TTL_MS = 5000;
const MAX_MANIFEST_BYTES = 16_384;
const MAX_IMAGES = 5;
const LIST_CACHE = "public, max-age=300";
const EMPTY_LIST_CACHE = "public, max-age=60";
const IMAGE_CACHE = "public, max-age=86400";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const UUID_PATTERN = new RegExp(`^${UUID}$`);
const IMAGE_PATH_PATTERN = new RegExp(
  `^${ENTRY_ART_PATH}/${UUID}/(?:large|small)$`
);
const FOCUS_VALUES = ["center", "top", "bottom", "left", "right"] as const;
const SIZES = ["large", "small"] as const;
const WEAK_PREFIX = /^W\//;

type Focus = (typeof FOCUS_VALUES)[number];
type Size = (typeof SIZES)[number];

interface ManifestFile {
  height: number;
  key: string;
  width: number;
}

interface ManifestImage {
  focus: Focus;
  id: string;
  large: ManifestFile;
  small: ManifestFile;
}

export interface EntryArtManifest {
  images: ManifestImage[];
  version: number;
}

/** The path of a picture, which the security headers answer with the CSP of image bytes (`sandbox`). */
export function isEntryArtImagePath(path: string): boolean {
  return IMAGE_PATH_PATTERN.test(path);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(
  value: Record<string, unknown>,
  keys: readonly string[]
): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => key in value);
}

function isInteger(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

/** The key the Admin writes for a file of this id, JPEG only (the route always answers `image/jpeg`). */
function isFileKey(key: unknown, id: string, size: Size): key is string {
  return (
    typeof key === "string" &&
    new RegExp(`^entry-art/v1/${id}/${UUID}-${size}\\.jpg$`).test(key)
  );
}

/** The large file is 4:5 from 1200 to 1600 px wide; the small one, exactly 800 x 1000 (the CHECKs of `platform_entry_art`). */
function isFileSize(size: Size, width: number, height: number): boolean {
  if (size === "small") {
    return width === 800 && height === 1000;
  }
  return (
    width >= 1200 &&
    width <= 1600 &&
    height >= 1500 &&
    height <= 2000 &&
    Math.abs(height * 4 - width * 5) <= 5
  );
}

function parseFile(
  value: unknown,
  id: string,
  size: Size
): ManifestFile | null {
  if (!(isRecord(value) && hasExactKeys(value, ["height", "key", "width"]))) {
    return null;
  }
  const { height, key, width } = value;
  if (
    !(
      isFileKey(key, id, size) &&
      isInteger(width, 1, 4096) &&
      isInteger(height, 1, 4096) &&
      isFileSize(size, width, height)
    )
  ) {
    return null;
  }
  return { height, key, width };
}

function parseImage(value: unknown): ManifestImage | null {
  if (
    !(
      isRecord(value) &&
      hasExactKeys(value, ["focus", "id", "large", "small"]) &&
      typeof value.id === "string" &&
      UUID_PATTERN.test(value.id) &&
      FOCUS_VALUES.includes(value.focus as Focus)
    )
  ) {
    return null;
  }
  const large = parseFile(value.large, value.id, "large");
  const small = parseFile(value.small, value.id, "small");
  if (large === null || small === null) {
    return null;
  }
  return { focus: value.focus as Focus, id: value.id, large, small };
}

/**
 * The manifest, by a strict schema: exactly these fields, at most five pictures, no id twice; anything else in it
 * makes the whole manifest unreadable (the screen falls back to its drawing), never a partial list.
 */
export function parseEntryArtManifest(value: unknown): EntryArtManifest | null {
  if (
    !(
      isRecord(value) &&
      hasExactKeys(value, ["images", "version"]) &&
      isInteger(value.version, 0, Number.MAX_SAFE_INTEGER) &&
      Array.isArray(value.images) &&
      value.images.length <= MAX_IMAGES
    )
  ) {
    return null;
  }
  const images: ManifestImage[] = [];
  for (const item of value.images) {
    const image = parseImage(item);
    if (image === null || images.some(({ id }) => id === image.id)) {
      return null;
    }
    images.push(image);
  }
  return { images, version: value.version };
}

export interface EntryArtRoutesOptions {
  /** The clock of the memory of the manifest; tests pass their own. */
  now?: () => number;
}

type ManifestRead =
  | { manifest: EntryArtManifest; state: "ready" }
  | { state: "empty"; transient?: true };

const EMPTY: ManifestRead = { state: "empty" };
const FAILED: ManifestRead = { state: "empty", transient: true };

type PlatformAssetObject = NonNullable<
  Awaited<ReturnType<PlatformAssetsBinding["get"]>>
>;

/** The bytes, or only the headers for HEAD and for an `If-None-Match` that names this object (304). */
async function imageResponse(
  context: Context<ServerEnv>,
  object: PlatformAssetObject
): Promise<Response> {
  const headers = {
    "Cache-Control": IMAGE_CACHE,
    "Content-Type": "image/jpeg",
    ETag: object.httpEtag,
  };
  const unchanged = (context.req.header("if-none-match") ?? "")
    .split(",")
    .some((tag) => tag.trim().replace(WEAK_PREFIX, "") === object.httpEtag);
  if (unchanged) {
    await object.body.cancel().catch(() => undefined);
    return context.body(null, 304, headers);
  }
  const sized = { ...headers, "Content-Length": String(object.size) };
  if (context.req.method === "HEAD") {
    await object.body.cancel().catch(() => undefined);
    return context.body(null, 200, sized);
  }
  return context.body(object.body, 200, sized);
}

function notFound(context: Context<ServerEnv>): Response {
  return context.json(
    { error: { code: "not_found" }, requestId: context.get("requestId") },
    404,
    { "Cache-Control": "no-store" }
  );
}

function emptyList(
  context: Context<ServerEnv>,
  cacheControl: string
): Response {
  return context.json({ images: [], version: 0 }, 200, {
    "Cache-Control": cacheControl,
  });
}

export function createEntryArtRoutes({
  now = Date.now,
}: EntryArtRoutesOptions = {}) {
  const warned = new Set<string>();
  const warnOnce = (event: string, fields: Record<string, string> = {}) => {
    if (!warned.has(event)) {
      warned.add(event);
      logger.warn(event, fields);
    }
  };
  let cached:
    | { at: number; read: Promise<ManifestRead>; ttl: number }
    | undefined;

  async function loadManifest(
    env: ServerEnv["Bindings"]
  ): Promise<ManifestRead> {
    try {
      const object = await env.PLATFORM_ASSETS?.get(ENTRY_ART_MANIFEST_KEY);
      if (object === undefined) {
        warnOnce("entry_art_bucket_missing");
        return EMPTY;
      }
      if (object === null) {
        return EMPTY;
      }
      if (object.size > MAX_MANIFEST_BYTES) {
        await object.body.cancel().catch(() => undefined);
        logger.warn("entry_art_manifest_unreadable", { reason: "too_large" });
        return EMPTY;
      }
      const manifest = parseEntryArtManifest(JSON.parse(await object.text()));
      if (manifest === null) {
        logger.warn("entry_art_manifest_unreadable", { reason: "invalid" });
        return EMPTY;
      }
      return { manifest, state: "ready" };
    } catch (error) {
      const invalid = error instanceof SyntaxError;
      logger.warn("entry_art_manifest_unreadable", {
        reason: invalid ? "invalid" : "bucket_failed",
      });
      return invalid ? EMPTY : FAILED;
    }
  }

  function manifestOf(env: ServerEnv["Bindings"]): Promise<ManifestRead> {
    const at = now();
    if (
      cached === undefined ||
      at - cached.at >= cached.ttl ||
      at < cached.at
    ) {
      const entry = { at, read: loadManifest(env), ttl: MANIFEST_TTL_MS };
      cached = entry;
      entry.read.then((read) => {
        if (read === FAILED) {
          entry.ttl = FAILURE_TTL_MS;
        }
      });
    }
    return cached.read;
  }

  /** Over the limit or with the limiter failing: no pictures. Without the binding (local), every request passes. */
  const limit: MiddlewareHandler<ServerEnv> = async (context, next) => {
    const limiter = context.env.ENTRY_ART_RATE_LIMIT;
    const secret = context.env.BETTER_AUTH_SECRET;
    const ip = clientIp(context.req.raw);
    if (limiter === undefined || !secret) {
      warnOnce("rate_limit_binding_missing", { scope: LIMITER_SCOPE });
    } else if (ip !== undefined) {
      let allowed = false;
      try {
        ({ success: allowed } = await limiter.limit({
          key: await limiterKey(secret, LIMITER_SCOPE, ip),
        }));
        if (!allowed) {
          logger.warn("rate_limited", {
            bucket: "entry-art",
            keyType: "ip",
            requestId: context.get("requestId"),
            route: ENTRY_ART_PATH,
            scope: LIMITER_SCOPE,
          });
        }
      } catch {
        logger.warn("rate_limit_unavailable", {
          requestId: context.get("requestId"),
          scope: LIMITER_SCOPE,
        });
      }
      if (!allowed) {
        return context.req.path === ENTRY_ART_PATH
          ? emptyList(context, "no-store")
          : notFound(context);
      }
    }
    await next();
  };

  const app = new Hono<ServerEnv>();
  app.use(ENTRY_ART_PATH, limit);
  app.use(`${ENTRY_ART_PATH}/:id/:size`, limit);

  app.get(ENTRY_ART_PATH, async (context) => {
    const read = await manifestOf(context.env);
    if (read.state === "empty") {
      return emptyList(context, read.transient ? "no-store" : EMPTY_LIST_CACHE);
    }
    const { images, version } = read.manifest;
    return context.json(
      {
        images: images.map(({ focus, id, large, small }) => ({
          focus,
          id,
          large: { height: large.height, width: large.width },
          small: { height: small.height, width: small.width },
        })),
        version,
      },
      200,
      { "Cache-Control": LIST_CACHE }
    );
  });

  app.get(`${ENTRY_ART_PATH}/:id/:size`, async (context) => {
    const id = context.req.param("id");
    const size = context.req.param("size") as Size;
    if (!(UUID_PATTERN.test(id) && SIZES.includes(size))) {
      return notFound(context);
    }
    const read = await manifestOf(context.env);
    const image =
      read.state === "ready"
        ? read.manifest.images.find((item) => item.id === id)
        : undefined;
    if (image === undefined) {
      return notFound(context);
    }
    let object: PlatformAssetObject | null | undefined;
    try {
      object = await context.env.PLATFORM_ASSETS?.get(image[size].key);
    } catch {
      logger.warn("entry_art_image_unavailable", { reason: "bucket_failed" });
      return notFound(context);
    }
    return object ? imageResponse(context, object) : notFound(context);
  });

  return app;
}
