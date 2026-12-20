import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import {
  ENTRY_ART_MANIFEST_KEY,
  ENTRY_ART_PATH,
  isEntryArtImagePath,
  parseEntryArtManifest,
} from "./entry-art";

const ID = "0b3f7a52-6c1d-4e8a-9f20-1d2c3b4a5e6f";
const OTHER_ID = "7d1e2f30-4a5b-4c6d-8e7f-90a1b2c3d4e5";
const ATTEMPT = "c4d5e6f7-0819-4a2b-9c3d-4e5f60718293";
const LARGE_KEY = `entry-art/v1/${ID}/${ATTEMPT}-large.jpg`;
const SMALL_KEY = `entry-art/v1/${ID}/${ATTEMPT}-small.jpg`;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
const ETAG = '"5d41402abc4b2a76b9719d911017c592"';
const ADDRESS = "203.0.113.9";
const SECRET = "s".repeat(40);
const T0 = 1_796_400_000_000;

function manifestOf(images: unknown[] = [image()], version = 7) {
  return { images, version };
}

function image(id = ID, attempt = ATTEMPT) {
  return {
    focus: "top",
    id,
    large: {
      height: 2000,
      key: `entry-art/v1/${id}/${attempt}-large.jpg`,
      width: 1600,
    },
    small: {
      height: 1000,
      key: `entry-art/v1/${id}/${attempt}-small.jpg`,
      width: 800,
    },
  };
}

interface FakeObject {
  body: ReadableStream<Uint8Array>;
  httpEtag: string;
  size: number;
  text: () => Promise<string>;
}

function objectOf(
  bytes: Uint8Array
): FakeObject & { cancelled: () => boolean } {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    cancel: () => {
      cancelled = true;
    },
    start: (controller) => {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  return {
    body,
    cancelled: () => cancelled,
    httpEtag: ETAG,
    size: bytes.byteLength,
    text: () => Promise.resolve(new TextDecoder().decode(bytes)),
  };
}

function setup({
  limiter,
  manifest = manifestOf() as unknown,
  objects = { [LARGE_KEY]: JPEG, [SMALL_KEY]: JPEG.slice(0, 4) },
}: {
  limiter?: WorkerBindings["ENTRY_ART_RATE_LIMIT"] | null;
  /** `null`: no manifest in the bucket. */
  manifest?: unknown;
  objects?: Record<string, Uint8Array>;
} = {}) {
  let clock = T0;
  const opened: FakeObject[] = [];
  const get = vi.fn((key: string) => {
    if (key === ENTRY_ART_MANIFEST_KEY) {
      if (manifest === null) {
        return Promise.resolve(null);
      }
      const text =
        typeof manifest === "string" ? manifest : JSON.stringify(manifest);
      return Promise.resolve(objectOf(new TextEncoder().encode(text)));
    }
    const bytes = objects[key];
    if (bytes === undefined) {
      return Promise.resolve(null);
    }
    const object = objectOf(bytes);
    opened.push(object);
    return Promise.resolve(object);
  });
  const limit = vi.fn((_options: { key: string }) =>
    Promise.resolve({ success: true })
  );
  const env = {
    BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
    BETTER_AUTH_SECRET: SECRET,
    ENTRY_ART_RATE_LIMIT: limiter === null ? undefined : (limiter ?? { limit }),
    PLATFORM_ASSETS: { get },
  } as unknown as WorkerBindings;
  const app = createServerApp({ entryArtRoutes: { now: () => clock } });
  const call = (
    path: string,
    {
      headers = {},
      method = "GET",
    }: { headers?: Record<string, string>; method?: string } = {}
  ) =>
    app.request(
      path,
      { headers: { "cf-connecting-ip": ADDRESS, ...headers }, method },
      env
    );
  return {
    advance: (ms: number) => {
      clock += ms;
    },
    call,
    env,
    get,
    limit,
    opened,
  };
}

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/public/entry-art", () => {
  it("lists the pictures of the manifest without their keys, cached 5 minutes, with the inert API headers", async () => {
    const { call } = setup();
    const response = await call(ENTRY_ART_PATH);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      images: [
        {
          focus: "top",
          id: ID,
          large: { height: 2000, width: 1600 },
          small: { height: 1000, width: 800 },
        },
      ],
      version: 7,
    });
    expect(response.headers.get("cache-control")).toBe("public, max-age=300");
    expect(response.headers.get("content-security-policy")).toContain(
      "default-src 'none'"
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("answers an empty list for 60 seconds when the manifest is missing", async () => {
    const { call } = setup({ manifest: null });
    const response = await call(ENTRY_ART_PATH);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ images: [], version: 0 });
    expect(response.headers.get("cache-control")).toBe("public, max-age=60");
  });

  it.each([
    ["not JSON", "{oops"],
    ["a field more", { ...manifestOf(), extra: true }],
    ["a field more in a picture", manifestOf([{ ...image(), bytes: 1 }])],
    ["six pictures", manifestOf(Array.from({ length: 6 }, () => image()))],
    ["an id twice", manifestOf([image(), image()])],
    ["a key of another id", manifestOf([{ ...image(), id: OTHER_ID }])],
    [
      "a key outside entry-art",
      manifestOf([
        { ...image(), large: { ...image().large, key: "exports/v1/x.jpg" } },
      ]),
    ],
    [
      "a WebP key",
      manifestOf([
        {
          ...image(),
          large: { ...image().large, key: LARGE_KEY.replace(".jpg", ".webp") },
        },
      ]),
    ],
    [
      "a small file that is not 800 x 1000",
      manifestOf([{ ...image(), small: { ...image().small, width: 801 } }]),
    ],
    [
      "a large file out of 4:5",
      manifestOf([{ ...image(), large: { ...image().large, height: 1800 } }]),
    ],
    ["an unknown focus", manifestOf([{ ...image(), focus: "middle" }])],
    ["a negative version", manifestOf([image()], -1)],
  ])(
    "answers an empty list for 60 seconds, never a 5xx, for a manifest with %s",
    async (_name, manifest) => {
      const { call } = setup({ manifest });
      const response = await call(ENTRY_ART_PATH);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ images: [], version: 0 });
      expect(response.headers.get("cache-control")).toBe("public, max-age=60");
    }
  );

  it("answers an empty list when the bucket fails or is not bound", async () => {
    const failing = setup();
    failing.get.mockRejectedValue(new Error("r2 down"));
    const response = await failing.call(ENTRY_ART_PATH);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ images: [], version: 0 });
    expect(response.headers.get("cache-control")).toBe("no-store");

    const unbound = setup();
    (unbound.env as { PLATFORM_ASSETS?: unknown }).PLATFORM_ASSETS = undefined;
    const answer = await unbound.call(ENTRY_ART_PATH);
    expect(await answer.json()).toEqual({ images: [], version: 0 });
  });

  it("asks the bucket again 5 seconds after a failure, not 60", async () => {
    const { advance, call, get } = setup();
    get.mockRejectedValueOnce(new Error("r2 down"));
    expect(await (await call(ENTRY_ART_PATH)).json()).toEqual({
      images: [],
      version: 0,
    });
    advance(4999);
    await call(ENTRY_ART_PATH);
    expect(get).toHaveBeenCalledTimes(1);
    advance(1);
    const recovered = await call(ENTRY_ART_PATH);
    expect(get).toHaveBeenCalledTimes(2);
    expect((await recovered.json()).version).toBe(7);
  });

  it("keeps the manifest 60 seconds in the memory of the isolate", async () => {
    const { advance, call, get } = setup();
    await call(ENTRY_ART_PATH);
    advance(59_999);
    await call(ENTRY_ART_PATH);
    await call(`${ENTRY_ART_PATH}/${ID}/large`);
    expect(
      get.mock.calls.filter(([key]) => key === ENTRY_ART_MANIFEST_KEY)
    ).toHaveLength(1);
    advance(1);
    await call(ENTRY_ART_PATH);
    expect(
      get.mock.calls.filter(([key]) => key === ENTRY_ART_MANIFEST_KEY)
    ).toHaveLength(2);
  });

  it("answers HEAD with the headers and no body", async () => {
    const { call } = setup();
    const response = await call(ENTRY_ART_PATH, { method: "HEAD" });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=300");
    expect(await response.text()).toBe("");
  });

  it("takes no other method", async () => {
    const { call, get } = setup();
    const response = await call(ENTRY_ART_PATH, {
      headers: { origin: "https://polaris.example.invalid" },
      method: "POST",
    });
    expect(response.status).toBe(404);
    expect(get).not.toHaveBeenCalled();
  });

  it("reads no session: a cookie changes nothing and the answer sets none", async () => {
    const { call } = setup();
    const withCookie = await call(ENTRY_ART_PATH, {
      headers: { cookie: "__Secure-better-auth.session_token=abc.def" },
    });
    expect(withCookie.status).toBe(200);
    expect(withCookie.headers.get("set-cookie")).toBeNull();
    expect(withCookie.headers.get("vary")).toBeNull();
  });
});

describe("GET /api/public/entry-art/:id/:size", () => {
  it.each([
    ["large", JPEG],
    ["small", JPEG.slice(0, 4)],
  ])(
    "serves the %s JPEG of an id of the manifest, with the key of the manifest",
    async (size, bytes) => {
      const { call, get } = setup();
      const response = await call(`${ENTRY_ART_PATH}/${ID}/${size}`);
      expect(response.status).toBe(200);
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
      expect(get).toHaveBeenCalledWith(
        size === "large" ? LARGE_KEY : SMALL_KEY
      );
      expect(response.headers.get("content-type")).toBe("image/jpeg");
      expect(response.headers.get("cache-control")).toBe(
        "public, max-age=86400"
      );
      expect(response.headers.get("etag")).toBe(ETAG);
      expect(response.headers.get("content-length")).toBe(
        String(bytes.byteLength)
      );
      expect(response.headers.get("cross-origin-resource-policy")).toBe(
        "same-origin"
      );
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      const csp = response.headers.get("content-security-policy") ?? "";
      expect(csp).toContain("default-src 'none'");
      expect(csp.split(";").map((part) => part.trim())).toContain("sandbox");
    }
  );

  it.each([
    ["a list of tags", `"other", ${ETAG}`],
    ["the weak form", `W/${ETAG}`],
  ])("answers 304 to %s that names the object", async (_name, header) => {
    const { call } = setup();
    const response = await call(`${ENTRY_ART_PATH}/${ID}/large`, {
      headers: { "if-none-match": header },
    });
    expect(response.status).toBe(304);
  });

  it("answers 304 to the ETag it served, and HEAD without reading the body", async () => {
    const { call, opened } = setup();
    const unchanged = await call(`${ENTRY_ART_PATH}/${ID}/large`, {
      headers: { "if-none-match": ETAG },
    });
    expect(unchanged.status).toBe(304);
    expect(unchanged.headers.get("etag")).toBe(ETAG);
    const head = await call(`${ENTRY_ART_PATH}/${ID}/large`, {
      method: "HEAD",
    });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-length")).toBe(String(JPEG.byteLength));
    expect(await head.text()).toBe("");
    expect(
      opened.map((object) =>
        (object as ReturnType<typeof objectOf>).cancelled()
      )
    ).toEqual([true, true]);
  });

  it.each([
    ["an id out of the manifest", `${ENTRY_ART_PATH}/${OTHER_ID}/large`],
    ["a size that is not large or small", `${ENTRY_ART_PATH}/${ID}/medium`],
    ["an id that is not a UUID", `${ENTRY_ART_PATH}/..%2Fmanifest/large`],
    ["an upper-case id", `${ENTRY_ART_PATH}/${ID.toUpperCase()}/large`],
    ["the path without a size", `${ENTRY_ART_PATH}/${ID}`],
  ])(
    "answers 404 no-store for %s, without reaching the bucket for the file",
    async (_name, path) => {
      const { call, get } = setup();
      const response = await call(path);
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(
        get.mock.calls.filter(([key]) => key !== ENTRY_ART_MANIFEST_KEY)
      ).toEqual([]);
    }
  );

  it("answers 404 no-store when the manifest is missing, the object is gone or the bucket fails", async () => {
    const missing = setup({ manifest: null });
    expect((await missing.call(`${ENTRY_ART_PATH}/${ID}/large`)).status).toBe(
      404
    );

    const gone = setup({ objects: {} });
    const answer = await gone.call(`${ENTRY_ART_PATH}/${ID}/large`);
    expect(answer.status).toBe(404);
    expect(answer.headers.get("cache-control")).toBe("no-store");

    const failing = setup();
    await failing.call(ENTRY_ART_PATH);
    failing.get.mockRejectedValue(new Error("r2 down"));
    expect((await failing.call(`${ENTRY_ART_PATH}/${ID}/large`)).status).toBe(
      404
    );
  });

  it("stops serving a picture taken out of the manifest once the memory of 60 seconds ends", async () => {
    let manifest: unknown = manifestOf();
    const context = setup();
    context.get.mockImplementation((key: string) =>
      Promise.resolve(
        key === ENTRY_ART_MANIFEST_KEY
          ? objectOf(new TextEncoder().encode(JSON.stringify(manifest)))
          : objectOf(JPEG)
      )
    );
    expect((await context.call(`${ENTRY_ART_PATH}/${ID}/large`)).status).toBe(
      200
    );
    manifest = manifestOf([]);
    context.advance(60_000);
    expect((await context.call(`${ENTRY_ART_PATH}/${ID}/large`)).status).toBe(
      404
    );
  });
});

describe("the limit per address", () => {
  it("counts every request by an HMAC of the address, in a scope of its own", async () => {
    const { call, limit } = setup();
    await call(ENTRY_ART_PATH);
    await call(`${ENTRY_ART_PATH}/${ID}/small`);
    expect(limit).toHaveBeenCalledTimes(2);
    const [{ key }] = limit.mock.calls[0] ?? [{ key: "" }];
    expect(key).not.toContain(ADDRESS);
    expect(key.length).toBeGreaterThan(20);
  });

  it("answers no pictures over the limit: the empty list not cached, the picture 404, the bucket untouched", async () => {
    const limiter = { limit: vi.fn(() => Promise.resolve({ success: false })) };
    const { call, get } = setup({ limiter });
    const list = await call(ENTRY_ART_PATH);
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ images: [], version: 0 });
    expect(list.headers.get("cache-control")).toBe("no-store");
    const picture = await call(`${ENTRY_ART_PATH}/${ID}/large`);
    expect(picture.status).toBe(404);
    expect(picture.headers.get("cache-control")).toBe("no-store");
    expect(get).not.toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain(ADDRESS);
  });

  it("answers no pictures, never a 5xx, when the limiter fails", async () => {
    const limiter = { limit: vi.fn(() => Promise.reject(new Error("down"))) };
    const { call, get } = setup({ limiter });
    const list = await call(ENTRY_ART_PATH);
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ images: [], version: 0 });
    expect((await call(`${ENTRY_ART_PATH}/${ID}/large`)).status).toBe(404);
    expect(get).not.toHaveBeenCalled();
  });

  it("lets every request through without the binding (local), warning once", async () => {
    const { call } = setup({ limiter: null });
    expect((await call(ENTRY_ART_PATH)).status).toBe(200);
    expect((await call(`${ENTRY_ART_PATH}/${ID}/large`)).status).toBe(200);
    const missing = warn.mock.calls.filter(([entry]: unknown[]) =>
      JSON.stringify(entry).includes("rate_limit_binding_missing")
    );
    expect(missing).toHaveLength(1);
  });
});

describe("the parts", () => {
  it("recognizes only the path of a picture for the image headers", () => {
    expect(isEntryArtImagePath(`${ENTRY_ART_PATH}/${ID}/large`)).toBe(true);
    expect(isEntryArtImagePath(`${ENTRY_ART_PATH}/${ID}/small`)).toBe(true);
    expect(isEntryArtImagePath(ENTRY_ART_PATH)).toBe(false);
    expect(isEntryArtImagePath(`${ENTRY_ART_PATH}/${ID}/large/x`)).toBe(false);
  });

  it("accepts an empty manifest and every focus", () => {
    expect(parseEntryArtManifest({ images: [], version: 0 })).toEqual({
      images: [],
      version: 0,
    });
    for (const focus of ["center", "top", "bottom", "left", "right"]) {
      expect(
        parseEntryArtManifest(manifestOf([{ ...image(), focus }]))
      ).not.toBeNull();
    }
  });
});

describe("the reasons logged when the manifest or a picture cannot be read", () => {
  const MAX_MANIFEST_BYTES = 16_384;

  function logged(event: string) {
    return warn.mock.calls
      .map(
        ([entry]: unknown[]): Record<string, unknown> =>
          typeof entry === "string"
            ? (JSON.parse(entry) as Record<string, unknown>)
            : (entry as Record<string, unknown>)
      )
      .filter((entry: Record<string, unknown>) => entry.event === event);
  }

  function expectKeyAndAddressNotLogged() {
    const text = JSON.stringify(warn.mock.calls);
    expect(text).not.toContain("entry-art/");
    expect(text).not.toContain(ADDRESS);
  }

  it("warns once with too_large for a manifest 1 byte over 16 KiB, answering an empty list", async () => {
    const padding = " ".repeat(
      MAX_MANIFEST_BYTES + 1 - JSON.stringify(manifestOf()).length
    );
    const manifest = `${JSON.stringify(manifestOf())}${padding}`;
    expect(new TextEncoder().encode(manifest).byteLength).toBe(
      MAX_MANIFEST_BYTES + 1
    );
    const { call } = setup({ manifest });
    const response = await call(ENTRY_ART_PATH);
    expect(await response.json()).toEqual({ images: [], version: 0 });
    const entries = logged("entry_art_manifest_unreadable");
    expect(entries).toHaveLength(1);
    expect(entries[0]?.reason).toBe("too_large");
    expectKeyAndAddressNotLogged();
  });

  it.each([
    ["broken JSON", "{oops"],
    ["valid JSON outside the format", { ...manifestOf(), extra: true }],
  ])("warns once with invalid for %s", async (_name, manifest) => {
    const { call } = setup({ manifest });
    const response = await call(ENTRY_ART_PATH);
    expect(await response.json()).toEqual({ images: [], version: 0 });
    expect(response.headers.get("cache-control")).toBe("public, max-age=60");
    const entries = logged("entry_art_manifest_unreadable");
    expect(entries).toHaveLength(1);
    expect(entries[0]?.reason).toBe("invalid");
    expectKeyAndAddressNotLogged();
  });

  it("warns once with bucket_failed when the bucket throws on the manifest", async () => {
    const { call, get } = setup();
    get.mockRejectedValue(new Error("r2 down"));
    const response = await call(ENTRY_ART_PATH);
    expect(await response.json()).toEqual({ images: [], version: 0 });
    expect(response.headers.get("cache-control")).toBe("no-store");
    const entries = logged("entry_art_manifest_unreadable");
    expect(entries).toHaveLength(1);
    expect(entries[0]?.reason).toBe("bucket_failed");
    expectKeyAndAddressNotLogged();
  });

  it("warns once with bucket_failed and answers 404 when the bucket throws on the picture", async () => {
    const { call, get } = setup();
    expect((await call(ENTRY_ART_PATH)).status).toBe(200);
    get.mockRejectedValueOnce(new Error("r2 down"));
    const response = await call(`${ENTRY_ART_PATH}/${ID}/large`);
    expect(response.status).toBe(404);
    const entries = logged("entry_art_image_unavailable");
    expect(entries).toHaveLength(1);
    expect(entries[0]?.reason).toBe("bucket_failed");
    expect(logged("entry_art_manifest_unreadable")).toHaveLength(0);
    expectKeyAndAddressNotLogged();
  });
});
