import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createServerApp } from "../app";
import type { WorkerBindings } from "../environment";
import {
  ENTRY_ART_MANIFEST_KEY,
  ENTRY_ART_PATH,
  parseEntryArtManifest,
} from "./entry-art";

const ID = "0b3f7a52-6c1d-4e8a-9f20-1d2c3b4a5e6f";
const ATTEMPT = "c4d5e6f7-0819-4a2b-9c3d-4e5f60718293";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
const MAX_MANIFEST_BYTES = 16_384;
const T0 = 1_796_400_000_000;

/** `n` gives the picture an id of its own, and so its own keys. */
function image(n = 0, large = { height: 2000, width: 1600 }) {
  const id = n === 0 ? ID : `0000000${n}-0000-4000-8000-000000000000`;
  return {
    focus: "top",
    id,
    large: {
      ...large,
      key: `entry-art/v1/${id}/${ATTEMPT}-large.jpg`,
    },
    small: {
      height: 1000,
      key: `entry-art/v1/${id}/${ATTEMPT}-small.jpg`,
      width: 800,
    },
  };
}

function manifestOf(images: unknown[] = [image()], version = 7) {
  return { images, version };
}

function objectOf(bytes: Uint8Array) {
  return {
    body: new ReadableStream<Uint8Array>({
      start: (controller) => {
        controller.enqueue(bytes);
        controller.close();
      },
    }),
    httpEtag: '"5d41402abc4b2a76b9719d911017c592"',
    size: bytes.byteLength,
    text: () => Promise.resolve(new TextDecoder().decode(bytes)),
  };
}

/** A string `manifest` is the text of the file as it is, not JSON-encoded again. */
function setup(manifest: unknown = manifestOf()) {
  const get = vi.fn((key: string) => {
    if (key === ENTRY_ART_MANIFEST_KEY) {
      const text =
        typeof manifest === "string" ? manifest : JSON.stringify(manifest);
      return Promise.resolve(objectOf(new TextEncoder().encode(text)));
    }
    return Promise.resolve(objectOf(JPEG));
  });
  const env = {
    BETTER_AUTH_BASE_URL: "https://polaris.example.invalid",
    BETTER_AUTH_SECRET: "s".repeat(40),
    ENTRY_ART_RATE_LIMIT: { limit: () => Promise.resolve({ success: true }) },
    PLATFORM_ASSETS: { get },
  } as unknown as WorkerBindings;
  const app = createServerApp({ entryArtRoutes: { now: () => T0 } });
  const call = (path: string) =>
    app.request(
      path,
      { headers: { "cf-connecting-ip": "203.0.113.9" }, method: "GET" },
      env
    );
  const manifestReads = () =>
    get.mock.calls.filter(([key]) => key === ENTRY_ART_MANIFEST_KEY).length;
  return { call, get, manifestReads };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("what is not a record is not a manifest, a picture or a file", () => {
  it("refuses null as the manifest, without throwing", () => {
    expect(parseEntryArtManifest(null)).toBeNull();
  });

  it.each([
    ["a picture that is null", [null]],
    ["a large file that is null", [{ ...image(), large: null }]],
  ])("refuses a manifest with %s, without throwing", (_name, images) => {
    expect(parseEntryArtManifest(manifestOf(images))).toBeNull();
  });

  it("refuses a file with a field more than height, key and width", () => {
    const wide = { ...image().large, bytes: 1 };
    expect(
      parseEntryArtManifest(manifestOf([{ ...image(), large: wide }]))
    ).toBeNull();
  });
});

describe("the limits of the manifest", () => {
  it("takes the largest version a number can hold exactly, and not the next", () => {
    expect(
      parseEntryArtManifest(manifestOf([], Number.MAX_SAFE_INTEGER))
    ).toEqual({ images: [], version: Number.MAX_SAFE_INTEGER });
    expect(
      parseEntryArtManifest(manifestOf([], Number.MAX_SAFE_INTEGER + 1))
    ).toBeNull();
  });

  it("takes five pictures, each with an id of its own", () => {
    const five = [0, 1, 2, 3, 4].map((n) => image(n));
    expect(parseEntryArtManifest(manifestOf(five))?.images).toHaveLength(5);
  });

  it.each([
    ["the smallest width, with the height that goes with it", 1200, 1500],
    [
      "the edge of the tolerance of 4:5 (4 x height - 5 x width is -5)",
      1201,
      1500,
    ],
    ["the largest width and height", 1600, 2000],
  ])("takes a large file of %s", (_name, width, height) => {
    const parsed = parseEntryArtManifest(
      manifestOf([image(0, { height, width })])
    );
    expect(parsed?.images[0]?.large).toMatchObject({ height, width });
  });

  it.each([
    [
      "one pixel under the smallest width, the ratio and the height right",
      1199,
      1500,
    ],
    [
      "one pixel under the smallest height, the ratio and the width right",
      1200,
      1499,
    ],
    ["one pixel over the tolerance of 4:5", 1202, 1500],
    [
      "one pixel over the largest width, the ratio and the height right",
      1601,
      2000,
    ],
    [
      "one pixel over the largest height, the ratio and the width right",
      1600,
      2001,
    ],
  ])("refuses a large file %s", (_name, width, height) => {
    expect(
      parseEntryArtManifest(manifestOf([image(0, { height, width })]))
    ).toBeNull();
  });
});

describe("the size of the manifest file in the bucket", () => {
  const padded = (bytes: number) =>
    JSON.stringify(manifestOf()).padEnd(bytes, " ");

  it("reads a manifest of exactly 16 KiB", async () => {
    const { call } = setup(padded(MAX_MANIFEST_BYTES));
    const list = await (await call(ENTRY_ART_PATH)).json();
    expect(list.version).toBe(7);
  });

  it("answers the empty list for a manifest one byte over", async () => {
    const { call } = setup(padded(MAX_MANIFEST_BYTES + 1));
    expect(await (await call(ENTRY_ART_PATH)).json()).toEqual({
      images: [],
      version: 0,
    });
  });
});

describe("the memory of the manifest, in the same instant", () => {
  it("answers two requests of the same instant from one read of the bucket", async () => {
    const { call, manifestReads } = setup();
    await call(ENTRY_ART_PATH);
    await call(ENTRY_ART_PATH);
    expect(manifestReads()).toBe(1);
  });
});

describe("the path of a picture", () => {
  it.each([
    ["an id of the manifest with a size that does not exist", `${ID}/huge`],
    ["a text that is not an id with a size that exists", "not-a-uuid/large"],
  ])(
    "answers 404, no-store and before the bucket, for %s",
    async (_name, tail) => {
      const { call, get } = setup();
      const response = await call(`${ENTRY_ART_PATH}/${tail}`);
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(get).not.toHaveBeenCalled();
    }
  );
});
