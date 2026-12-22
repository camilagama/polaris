import {
  MediaImageTooLargeError,
  UnsupportedMediaImageError,
} from "@polaris/domain/catalog/media";
import { describe, expect, it, vi } from "vitest";
import {
  listProductMedia,
  mediaUploadMasterSize,
  prepareMediaUploadFile,
  prepareMediaUploadMaster,
  removeProductMedia,
  reorderProductMedia,
  uploadProductMedia,
} from "./media-upload";

const productId = "0199c2d0-0000-7000-8000-000000000001";
const assetId = "0199c2d0-0000-7000-8000-000000000002";
const requestId = "0199c2d0-0000-7000-8000-000000000003";
const origin = "https://polaris.example.invalid";
const crop = { height: 1, width: 1, x: 0, y: 0 };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
    status,
  });
}

const renderMaster = () =>
  vi.fn(
    async (_file: File, _crop: unknown) =>
      new Blob(["master"], { type: "image/jpeg" })
  );

function upload(
  fetcher: typeof fetch,
  extra: { variantIds?: readonly string[] } = {}
) {
  return uploadProductMedia(
    {
      crop,
      file: new File(["x"], "p.png", { type: "image/png" }),
      organizationId: "org-1",
      origin,
      productId,
      uploadCommandId: "de305d54-75b4-431b-adb2-eb6b9e546014",
      ...extra,
    },
    fetcher,
    { renderMaster: renderMaster() }
  );
}

describe("uploadProductMedia: what goes to the Worker", () => {
  it("sends no variant header for an empty list, and the list when it has ids", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => jsonResponse({}, 500));

    await upload(fetcher, { variantIds: [] }).catch(() => undefined);
    await upload(fetcher, { variantIds: ["v-1", "v-2"] }).catch(
      () => undefined
    );
    await upload(fetcher).catch(() => undefined);

    const [empty, listed, none] = fetcher.mock.calls.map(
      ([, init]) => new Headers(init?.headers)
    );
    expect(empty?.has("x-product-variant-ids")).toBe(false);
    expect(listed?.get("x-product-variant-ids")).toBe('["v-1","v-2"]');
    expect(none?.has("x-product-variant-ids")).toBe(false);
  });

  it("keeps the cookie to the page's own origin", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => jsonResponse({}, 500));

    await upload(fetcher).catch(() => undefined);

    expect(fetcher.mock.calls[0]?.[1]?.credentials).toBe("same-origin");
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("POST");
  });

  it("answers 502 invalid_media_response to a 200 that is not the contract", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      jsonResponse({ unexpected: true })
    );

    await expect(upload(fetcher)).rejects.toMatchObject({
      code: "invalid_media_response",
      name: "MediaUploadHttpError",
      status: 502,
    });
  });
});

describe("listProductMedia: what goes to the Worker", () => {
  const list = { media: [], requestId };

  it("asks for the store in the query and in the header, with the page's cookie", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => jsonResponse(list));

    await listProductMedia(
      { organizationId: "org-9", origin, productId },
      fetcher
    );

    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      `${origin}/api/products/${productId}/media?organizationId=org-9`
    );
    expect(new Headers(init?.headers).get("x-organization-id")).toBe("org-9");
    expect(init?.credentials).toBe("same-origin");
    expect(init?.method).toBe("GET");
  });

  it("hands the abort signal to the call when it has one, and none when it has not", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => jsonResponse(list));
    const controller = new AbortController();

    await listProductMedia(
      { organizationId: "org-1", origin, productId, signal: controller.signal },
      fetcher
    );
    await listProductMedia(
      { organizationId: "org-1", origin, productId },
      fetcher
    );

    expect(fetcher.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
    expect(fetcher.mock.calls[1]?.[1]).not.toHaveProperty("signal");
  });

  it("answers 502 invalid_media_list_response to a 200 that is not a list", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      jsonResponse({ unexpected: true })
    );

    await expect(
      listProductMedia({ organizationId: "org-1", origin, productId }, fetcher)
    ).rejects.toMatchObject({
      code: "invalid_media_list_response",
      status: 502,
    });
  });
});

describe("the writes of an image keep the page's cookie to its own origin", () => {
  it("on remove and on reorder", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => jsonResponse({}, 500));

    await removeProductMedia(
      { assetId, organizationId: "org-1", origin, productId },
      fetcher
    ).catch(() => undefined);
    await reorderProductMedia(
      { assetIds: [assetId], organizationId: "org-1", origin, productId },
      fetcher
    ).catch(() => undefined);

    expect(fetcher.mock.calls.map(([, init]) => init?.credentials)).toEqual([
      "same-origin",
      "same-origin",
    ]);
  });
});

describe("mediaUploadMasterSize: a very thin crop keeps one pixel", () => {
  it("on the height and on the width", () => {
    expect(mediaUploadMasterSize({ height: 1, width: 6000 })).toEqual({
      height: 1,
      width: 1200,
    });
    expect(mediaUploadMasterSize({ height: 6000, width: 1 })).toEqual({
      height: 1200,
      width: 1,
    });
  });
});

describe("prepareMediaUploadFile: the type the picker sends", () => {
  it.each([" image/jpeg", "image/jpeg ", "  image/jpeg  "])(
    "reads %j without the spaces around it",
    async (type) => {
      const prepared = await prepareMediaUploadFile(
        new File(["x"], "foto.bin", { type })
      );

      expect(prepared.type).toBe("image/jpeg");
      expect(prepared.name).toBe("foto.bin");
    }
  );

  it("falls back to the extension only when the type is blank", async () => {
    const blank = await prepareMediaUploadFile(
      new File(["x"], "foto.PNG", { type: "  " })
    );
    expect(blank.type).toBe("image/png");

    await expect(
      prepareMediaUploadFile(
        new File(["x"], "foto.png", { type: "text/plain" })
      )
    ).rejects.toBeInstanceOf(UnsupportedMediaImageError);
  });
});

describe("the name of what is sent when the original has only an extension", () => {
  it("is media.jpg for the master and for the HEIC raster", async () => {
    const master = await prepareMediaUploadMaster(
      new File(["x"], ".png", { type: "image/png" }),
      crop,
      { renderMaster: renderMaster() }
    );
    expect(master.name).toBe("media.jpg");

    const raster = await prepareMediaUploadFile(
      new File(["x"], ".heic", { type: "image/heic" }),
      { rasterizeHeic: async () => new Blob(["j"], { type: "image/jpeg" }) }
    );
    expect(raster.name).toBe("media.jpg");
  });
});

describe("the check of a HEIC raster", () => {
  it("refuses an empty JPEG as unsupported, not as an empty file to send", async () => {
    await expect(
      prepareMediaUploadFile(
        new File(["x"], "a.heic", { type: "image/heic" }),
        {
          rasterizeHeic: async () => new Blob([], { type: "image/jpeg" }),
        }
      )
    ).rejects.toBeInstanceOf(UnsupportedMediaImageError);
  });

  it("says too large for a raster over the limit", async () => {
    const big = new Blob([new Uint8Array(20_000_001)], { type: "image/jpeg" });
    await expect(
      prepareMediaUploadFile(
        new File(["x"], "a.heic", { type: "image/heic" }),
        {
          rasterizeHeic: async () => big,
        }
      )
    ).rejects.toBeInstanceOf(MediaImageTooLargeError);
  });
});
