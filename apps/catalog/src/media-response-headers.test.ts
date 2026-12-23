import { describe, expect, it, vi } from "vitest";
import { type MediaDependencies, serveMedia } from "./media";

const assetId = "0199a0a0-0000-7000-8000-000000000002";
const etag = `"${assetId}-master"`;
const request = {
  assetId,
  ifNoneMatch: null,
  productId: "0199a0a0-0000-7000-8000-000000000001",
  size: null,
  slug: "loja-da-ana",
};

function dependencies(
  overrides: Partial<MediaDependencies> = {}
): MediaDependencies {
  return {
    authorize: () =>
      Promise.resolve({
        byteSize: 6,
        contentType: "image/webp",
        storageKey: "media/v2/master.webp",
      }),
    getObject: () =>
      Promise.resolve({
        body: new Response("master").body as ReadableStream,
        size: 6,
      }),
    report: vi.fn(),
    ...overrides,
  };
}

describe("what the public image route tells a cache", () => {
  it("lets an image be kept for one minute, and says how long it is", async () => {
    const response = await serveMedia(request, dependencies());
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=60, s-maxage=60"
    );
    expect(response.headers.get("content-length")).toBe("6");
  });

  it("lets a missing image be remembered for 15 seconds only", async () => {
    const response = await serveMedia(
      request,
      dependencies({ authorize: () => Promise.resolve(null) })
    );
    expect(response.headers.get("cache-control")).toBe("public, max-age=15");
  });

  it("answers 304 with the cache and embedding headers when the tag comes after another in the list", async () => {
    const response = await serveMedia(
      { ...request, ifNoneMatch: `"other", ${etag}` },
      dependencies()
    );
    expect(response.status).toBe(304);
    expect(response.headers.get("etag")).toBe(etag);
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=60, s-maxage=60"
    );
    expect(response.headers.get("cross-origin-resource-policy")).toBe(
      "cross-origin"
    );
  });

  it("reports a bucket that fails to read, so an outage shows in the logs", async () => {
    const failure = new Error("bucket down");
    const report = vi.fn();
    const response = await serveMedia(
      request,
      dependencies({ getObject: () => Promise.reject(failure), report })
    );
    expect(response.status).toBe(502);
    expect(report).toHaveBeenCalledExactlyOnceWith(
      "catalog_media_read_failed",
      failure
    );
  });
});
