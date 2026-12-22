import {
  MAX_MEDIA_INPUT_BYTES,
  MAX_PRODUCT_MEDIA,
} from "@polaris/domain/catalog/media";
import { MAX_PRODUCT_VARIANTS } from "@polaris/domain/catalog/product";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MediaBucketBinding, ServerEnv } from "../environment";
import { requestIdMiddleware } from "../middleware/request-id";
import { TenantRequestContextError } from "../request-context-error";
import { createMediaRoutes, type MediaRouteDependencies } from "./media";

const organizationId = "org-edges";
// a no-break space survives the trimming of a header value, but not `String.prototype.trim`
const paddedOrganizationId = "\u00a0org-edges";
const productId = "0199c2d0-0000-7000-8000-000000000001";
const assetId = "0199c2d0-0000-7000-8000-000000000002";
const uploadCommandId = "de305d54-75b4-431b-adb2-eb6b9e546014";
const MASTER_KEY_PATTERN = /^media\/v2\//;
const BASE = "https://polaris.example.invalid";
const CROP = JSON.stringify({ height: 1, width: 1, x: 0, y: 0 });
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const processed = {
  byteLength: 4,
  bytes: new Uint8Array([82, 73, 70, 70]),
  contentType: "image/webp" as const,
  height: 200,
  width: 600,
};
const mediaAsset = {
  assetId,
  byteSize: 4,
  contentType: "image/webp" as const,
  createdAt: "2026-10-10T12:00:00.000Z",
  height: 200,
  position: 0,
  variantIds: [],
  width: 600,
};

function createTestApp(overrides: Partial<MediaRouteDependencies> = {}) {
  const stored = new Map<string, Uint8Array>();
  const mediaBucket: MediaBucketBinding = {
    delete: vi.fn((key) => {
      stored.delete(key);
      return Promise.resolve();
    }),
    get: vi.fn((key) => {
      const bytes = stored.get(key);
      if (!bytes) {
        return Promise.resolve(null);
      }
      return Promise.resolve({
        arrayBuffer: () => Promise.resolve(bytes.slice().buffer as ArrayBuffer),
        body: new Response(bytes.slice().buffer as ArrayBuffer)
          .body as ReadableStream<Uint8Array>,
        httpEtag: '"test-etag"',
        size: bytes.byteLength,
        uploaded: new Date("2026-10-10T12:00:00.000Z"),
      });
    }),
    head: vi.fn(() => Promise.resolve(null)),
    list: vi.fn(() => Promise.resolve({ objects: [], truncated: false })),
    put: vi.fn((key, value, options) => {
      if (options?.onlyIf?.get("if-none-match") === "*" && stored.has(key)) {
        return Promise.resolve(null);
      }
      stored.set(key, new Uint8Array(value));
      return Promise.resolve({ etag: "test-etag" });
    }),
  };
  const identity = {
    capability: "product:update",
    organizationId,
    role: "owner",
    userId: "verified-session-user",
  };
  const dependencies = {
    assertProductCanReceiveMedia: vi.fn(() => Promise.resolve(undefined)),
    createProductMediaAsset: vi.fn(() =>
      Promise.resolve({ asset: mediaAsset, replayed: false })
    ),
    findMediaUploadCommand: vi.fn(() => Promise.resolve(undefined)),
    getMediaAssetForDelivery: vi.fn(() => Promise.resolve(null)),
    listDeliverableMediaAssetIds: vi.fn(() => Promise.resolve(new Set())),
    listProductMedia: vi.fn(() => Promise.resolve([])),
    processMediaDerivative: vi.fn(() => Promise.resolve(processed)),
    processMediaImage: vi.fn(() => Promise.resolve(processed)),
    removeProductMedia: vi.fn(() => Promise.resolve({ removed: true })),
    reorderProductMedia: vi.fn(() => Promise.resolve([mediaAsset])),
    withTenantRequestContext: vi.fn(
      ({
        operation,
      }: {
        operation: (
          transaction: unknown,
          identity: unknown
        ) => Promise<unknown>;
      }) => operation({}, identity)
    ),
    ...overrides,
  } as unknown as MediaRouteDependencies;
  const app = new Hono<ServerEnv>();
  app.use("*", requestIdMiddleware);
  app.route("/", createMediaRoutes(dependencies));
  const bindings: ServerEnv["Bindings"] = {
    HYPERDRIVE: { connectionString: "postgresql://test.invalid/neondb" },
    IMAGES: {} as never,
    MEDIA_BUCKET: mediaBucket,
    MEDIA_THUMBS_ENABLED: "true",
  };
  return { app, bindings, dependencies, mediaBucket, stored };
}

function uploadHeaders(
  input: { contentLength?: string; crop?: string; variantIds?: string } = {}
): Record<string, string> {
  return {
    ...(input.contentLength === undefined
      ? {}
      : { "content-length": input.contentLength }),
    "content-type": "image/jpeg",
    "x-media-crop": input.crop ?? CROP,
    "x-organization-id": organizationId,
    "x-product-variant-ids": input.variantIds ?? "[]",
    "x-upload-id": uploadCommandId,
  };
}

function upload(
  body: Uint8Array | ReadableStream<Uint8Array>,
  headers: Parameters<typeof uploadHeaders>[0] = {}
) {
  return new Request(`${BASE}/api/products/${productId}/media`, {
    body:
      body instanceof Uint8Array ? (body.slice().buffer as ArrayBuffer) : body,
    duplex: "half",
    headers: uploadHeaders(headers),
    method: "POST",
  } as RequestInit);
}

/** A stream of `totalBytes` in chunks of at most `chunkBytes`; `state` shows whether the reader walked away from it. */
function streamOf(
  totalBytes: number,
  chunkBytes: number,
  options: { endless?: boolean } = {}
) {
  const state = { cancelled: false };
  let sent = 0;
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      state.cancelled = true;
    },
    pull(controller) {
      if (sent >= totalBytes) {
        if (!options.endless) {
          controller.close();
        }
        return;
      }
      const size = Math.min(chunkBytes, totalBytes - sent);
      controller.enqueue(new Uint8Array(size).fill(7));
      sent += size;
    },
  });
  return { state, stream };
}

function logLineOf(first: unknown): Record<string, unknown> {
  if (typeof first === "string") {
    try {
      return JSON.parse(first) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return typeof first === "object" && first !== null
    ? (first as Record<string, unknown>)
    : {};
}

function captureLogs() {
  const spies = [
    vi.spyOn(console, "error").mockImplementation(() => undefined),
    vi.spyOn(console, "info").mockImplementation(() => undefined),
    vi.spyOn(console, "log").mockImplementation(() => undefined),
    vi.spyOn(console, "warn").mockImplementation(() => undefined),
  ];
  return () =>
    spies
      .flatMap((spy) => spy.mock.calls.map(([first]) => first))
      .map((first) => logLineOf(first));
}

async function codeOf(response: Response) {
  const body = (await response.json()) as { error?: { code?: string } };
  return body.error?.code;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the limits of the upload's headers are inclusive", () => {
  const padded = (json: string, length: number) =>
    `${json.slice(0, -1)}${" ".repeat(length - json.length)}${json.slice(-1)}`;

  it("accepts a crop header of exactly 2048 characters and refuses one of 2049", async () => {
    const accepted = createTestApp();
    const ok = await accepted.app.fetch(
      upload(new Uint8Array([1, 2, 3]), { crop: padded(CROP, 2048) }),
      accepted.bindings
    );
    expect(ok.status).toBe(201);
    const refused = createTestApp();
    const over = await refused.app.fetch(
      upload(new Uint8Array([1, 2, 3]), { crop: padded(CROP, 2049) }),
      refused.bindings
    );
    expect(over.status).toBe(400);
    expect(await codeOf(over)).toBe("invalid_media_upload_request");
  });

  it("accepts a variant list header of exactly 4096 characters and refuses one of 4097", async () => {
    const accepted = createTestApp();
    const ok = await accepted.app.fetch(
      upload(new Uint8Array([1, 2, 3]), { variantIds: padded("[]", 4096) }),
      accepted.bindings
    );
    expect(ok.status).toBe(201);
    const refused = createTestApp();
    const over = await refused.app.fetch(
      upload(new Uint8Array([1, 2, 3]), { variantIds: padded("[]", 4097) }),
      refused.bindings
    );
    expect(over.status).toBe(400);
    expect(await codeOf(over)).toBe("invalid_media_upload_request");
  });

  it("accepts as many variant IDs as a product may have and refuses one more", async () => {
    const ids = (count: number) =>
      JSON.stringify(Array.from({ length: count }, (_, n) => uuid(n + 100)));
    const accepted = createTestApp();
    const ok = await accepted.app.fetch(
      upload(new Uint8Array([1, 2, 3]), {
        variantIds: ids(MAX_PRODUCT_VARIANTS),
      }),
      accepted.bindings
    );
    expect(ok.status).toBe(201);
    const refused = createTestApp();
    const over = await refused.app.fetch(
      upload(new Uint8Array([1, 2, 3]), {
        variantIds: ids(MAX_PRODUCT_VARIANTS + 1),
      }),
      refused.bindings
    );
    expect(over.status).toBe(400);
    expect(await codeOf(over)).toBe("invalid_media_upload_request");
  });

  it("refuses the same variant ID twice", async () => {
    const { app, bindings, dependencies } = createTestApp();
    const response = await app.fetch(
      upload(new Uint8Array([1, 2, 3]), {
        variantIds: JSON.stringify([uuid(100), uuid(100)]),
      }),
      bindings
    );
    expect(response.status).toBe(400);
    expect(await codeOf(response)).toBe("invalid_media_upload_request");
    expect(dependencies.createProductMediaAsset).not.toHaveBeenCalled();
  });
});

describe("the size of the upload", () => {
  it("does not answer 413 to a declared length of exactly the limit: only the body can tell", async () => {
    const { app, bindings } = createTestApp();
    const response = await app.fetch(
      upload(new Uint8Array([1, 2, 3]), {
        contentLength: String(MAX_MEDIA_INPUT_BYTES),
      }),
      bindings
    );
    expect(response.status).toBe(400);
    expect(await codeOf(response)).toBe("invalid_media_upload_request");
  });

  it("reads a body of exactly the limit when no length is declared", async () => {
    const { app, bindings, dependencies } = createTestApp();
    const { stream } = streamOf(MAX_MEDIA_INPUT_BYTES, 1_000_000);
    const response = await app.fetch(upload(stream), bindings);
    expect(response.status).toBe(201);
    const [input] =
      vi.mocked(dependencies.processMediaImage).mock.calls[0] ?? [];
    expect(input?.sourceBytes.byteLength).toBe(MAX_MEDIA_INPUT_BYTES);
  });

  it("answers 413 to a body one byte over the limit and walks away from the stream", async () => {
    const { app, bindings, dependencies } = createTestApp();
    const { state, stream } = streamOf(MAX_MEDIA_INPUT_BYTES + 1, 1_000_000, {
      endless: true,
    });
    const response = await app.fetch(upload(stream), bindings);
    expect(response.status).toBe(413);
    expect(await codeOf(response)).toBe("media_image_too_large");
    expect(state.cancelled).toBe(true);
    expect(dependencies.processMediaImage).not.toHaveBeenCalled();
  });

  it("refuses a body longer than the length it declared", async () => {
    const { app, bindings, dependencies } = createTestApp();
    const response = await app.fetch(
      upload(new Uint8Array([1, 2, 3]), { contentLength: "2" }),
      bindings
    );
    expect(response.status).toBe(400);
    expect(await codeOf(response)).toBe("invalid_media_upload_request");
    expect(dependencies.processMediaImage).not.toHaveBeenCalled();
  });

  it("hands the image processor every chunk in its place", async () => {
    const { app, bindings, dependencies } = createTestApp();
    const chunks = [new Uint8Array([1, 2]), new Uint8Array([3, 4, 5])];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(chunk);
        }
        controller.close();
      },
    });
    const response = await app.fetch(upload(stream), bindings);
    expect(response.status).toBe(201);
    const [input] =
      vi.mocked(dependencies.processMediaImage).mock.calls[0] ?? [];
    expect(Array.from(input?.sourceBytes ?? [])).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("the marker and the master of an upload are written once", () => {
  it("writes the staging marker only if none is there", async () => {
    const { app, bindings, mediaBucket } = createTestApp();
    await app.fetch(upload(new Uint8Array([1, 2, 3])), bindings);
    const [, , options] = vi.mocked(mediaBucket.put).mock.calls[0] ?? [];
    expect(options?.onlyIf?.get("if-none-match")).toBe("*");
  });

  describe("when the master is already there", () => {
    function withExistingMaster(existing: Uint8Array) {
      const fixture = createTestApp();
      const original = vi
        .mocked(fixture.mediaBucket.put)
        .getMockImplementation();
      vi.mocked(fixture.mediaBucket.put).mockImplementation(
        (key, value, options) => {
          if (String(key).startsWith("media/v2/")) {
            fixture.stored.set(String(key), existing);
            return Promise.resolve(null);
          }
          return (original as NonNullable<typeof original>)(
            key,
            value,
            options
          );
        }
      );
      return fixture;
    }

    it("goes on with the same bytes, leaving the object as it is", async () => {
      const { app, bindings, dependencies, mediaBucket, stored } =
        withExistingMaster(processed.bytes);
      const response = await app.fetch(
        upload(new Uint8Array([1, 2, 3])),
        bindings
      );
      expect(response.status).toBe(201);
      expect(dependencies.createProductMediaAsset).toHaveBeenCalledTimes(1);
      expect(
        [...stored.keys()].some((key) => key.startsWith("media/v2/"))
      ).toBe(true);
      expect(mediaBucket.delete).not.toHaveBeenCalledWith(
        expect.stringMatching(MASTER_KEY_PATTERN)
      );
    });

    it("answers 409 for other bytes under the same key", async () => {
      const { app, bindings, dependencies } = withExistingMaster(
        new Uint8Array([9, 9, 9, 9])
      );
      const response = await app.fetch(
        upload(new Uint8Array([1, 2, 3])),
        bindings
      );
      expect(response.status).toBe(409);
      expect(await codeOf(response)).toBe("media_upload_command_conflict");
      expect(dependencies.createProductMediaAsset).not.toHaveBeenCalled();
    });
  });
});

describe("a refusal of the request context", () => {
  async function refusedWith(
    code: ConstructorParameters<typeof TenantRequestContextError>[0]
  ) {
    const lines = captureLogs();
    const { app, bindings } = createTestApp({
      withTenantRequestContext: vi.fn(() =>
        Promise.reject(new TenantRequestContextError(code))
      ) as never,
    });
    const response = await app.fetch(
      new Request(`${BASE}/api/products/${productId}/media`, {
        headers: { "x-organization-id": organizationId },
      }),
      bindings
    );
    return { lines: lines(), response };
  }

  it("is logged as a server error when the authentication is unavailable", async () => {
    const { lines, response } = await refusedWith("authentication_unavailable");
    expect(response.status).toBe(503);
    expect(lines.filter((line) => line.event === "server_error")).toHaveLength(
      1
    );
  });

  it.each(["session_required", "legal_acceptance_required"] as const)(
    "is not logged as a server error when it is %s: it is the person's to fix",
    async (code) => {
      const { lines, response } = await refusedWith(code);
      expect(response.status).toBe(code === "session_required" ? 401 : 403);
      expect(lines.filter((line) => line.event === "server_error")).toEqual([]);
    }
  );
});

describe("an organization ID with spaces around it is never forwarded", () => {
  it("on the delivery of an image", async () => {
    const { app, bindings, dependencies } = createTestApp();
    const response = await app.fetch(
      new Request(`${BASE}/api/media/${assetId}`, {
        headers: { "x-organization-id": paddedOrganizationId },
      }),
      bindings
    );
    expect(response.status).toBe(400);
    expect(dependencies.withTenantRequestContext).not.toHaveBeenCalled();
  });

  it("on the list of thumbnails", async () => {
    const { app, bindings, dependencies } = createTestApp();
    const response = await app.fetch(
      new Request(`${BASE}/api/media/thumbs?ids=${assetId}`, {
        headers: { "x-organization-id": paddedOrganizationId },
      }),
      bindings
    );
    expect(response.status).toBe(400);
    expect(dependencies.withTenantRequestContext).not.toHaveBeenCalled();
  });

  it("on the list of a product's media", async () => {
    const { app, bindings, dependencies } = createTestApp();
    const response = await app.fetch(
      new Request(`${BASE}/api/products/${productId}/media`, {
        headers: { "x-organization-id": paddedOrganizationId },
      }),
      bindings
    );
    expect(response.status).toBe(400);
    expect(dependencies.withTenantRequestContext).not.toHaveBeenCalled();
  });

  it("on the order of a product's media", async () => {
    const { app, bindings, dependencies } = createTestApp();
    const response = await app.fetch(
      new Request(`${BASE}/api/products/${productId}/media/order`, {
        body: JSON.stringify({ assetIds: [] }),
        headers: { "x-organization-id": paddedOrganizationId },
        method: "PUT",
      }),
      bindings
    );
    expect(response.status).toBe(400);
    expect(dependencies.withTenantRequestContext).not.toHaveBeenCalled();
  });
});

describe("the order of a product's media", () => {
  const orderRequest = (count: number) =>
    new Request(`${BASE}/api/products/${productId}/media/order`, {
      body: JSON.stringify({
        assetIds: Array.from({ length: count }, (_, n) => uuid(n + 500)),
      }),
      headers: { "x-organization-id": organizationId },
      method: "PUT",
    });

  it("takes as many images as a product may have", async () => {
    const { app, bindings, dependencies } = createTestApp();
    const response = await app.fetch(orderRequest(MAX_PRODUCT_MEDIA), bindings);
    expect(response.status).toBe(200);
    expect(dependencies.reorderProductMedia).toHaveBeenCalledTimes(1);
  });

  it("refuses one image more", async () => {
    const { app, bindings, dependencies } = createTestApp();
    const response = await app.fetch(
      orderRequest(MAX_PRODUCT_MEDIA + 1),
      bindings
    );
    expect(response.status).toBe(400);
    expect(dependencies.reorderProductMedia).not.toHaveBeenCalled();
  });
});
