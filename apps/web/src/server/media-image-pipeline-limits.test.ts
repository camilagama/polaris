import {
  MAX_MEDIA_INPUT_BYTES,
  MAX_MEDIA_OUTPUT_EDGE,
  MediaImageProcessingError,
  MediaTransformQuotaExceededError,
  UnsupportedMediaImageError,
} from "@polaris/domain/catalog/media";
import { describe, expect, it, vi } from "vitest";
import {
  isMediaTransformQuotaExceeded,
  processMediaDerivative,
  processMediaImage,
} from "./media-image-pipeline";

interface Dimensions {
  format: string;
  height: number;
  width: number;
}

const WEBP_HEADERS = { "Content-Type": "image/webp" };

function binding(options: {
  decoded: Dimensions;
  output: Dimensions;
  response?: () => Response;
}) {
  let infoCalls = 0;
  const transformer = {
    output: vi.fn(() =>
      Promise.resolve({
        response:
          options.response ??
          (() =>
            new Response(new Uint8Array([82, 73, 70, 70]), {
              headers: WEBP_HEADERS,
            })),
      })
    ),
    transform: vi.fn(() => transformer),
  };
  return {
    info: vi.fn(() => {
      infoCalls += 1;
      return Promise.resolve(
        infoCalls === 1 ? options.decoded : options.output
      );
    }),
    input: vi.fn(() => transformer),
  };
}

const FULL_CROP = { height: 1, width: 1, x: 0, y: 0 };
const JPEG_4000 = { format: "image/jpeg", height: 3000, width: 4000 };
const WEBP_OUT = { format: "image/webp", height: 900, width: 1200 };
const WEBP_SOURCE = { format: "image/webp", height: 100, width: 200 };

describe("isMediaTransformQuotaExceeded", () => {
  it("recognizes a bare provider error with code 9422, numeric or textual, and the quota error", () => {
    expect(isMediaTransformQuotaExceeded({ code: 9422 })).toBe(true);
    expect(isMediaTransformQuotaExceeded({ code: "9422" })).toBe(true);
    expect(
      isMediaTransformQuotaExceeded(new MediaTransformQuotaExceededError())
    ).toBe(true);
  });

  it("does not take other errors for the quota", () => {
    expect(isMediaTransformQuotaExceeded({ code: 9412 })).toBe(false);
    expect(isMediaTransformQuotaExceeded(new Error("9422"))).toBe(false);
    expect(isMediaTransformQuotaExceeded(undefined)).toBe(false);
  });
});

describe("processMediaImage limits", () => {
  it("accepts a source of exactly the input limit and an output of exactly the edge limit", async () => {
    const images = binding({ decoded: JPEG_4000, output: WEBP_OUT });

    const result = await processMediaImage({
      crop: FULL_CROP,
      declaredContentType: "image/jpeg",
      images,
      sourceBytes: new Uint8Array(MAX_MEDIA_INPUT_BYTES),
    });

    expect(result.width).toBe(MAX_MEDIA_OUTPUT_EDGE);
    expect(result.height).toBe(900);
  });

  it("refuses an empty source without asking the provider to read it", async () => {
    const images = binding({ decoded: JPEG_4000, output: WEBP_OUT });

    await expect(
      processMediaImage({
        crop: FULL_CROP,
        images,
        sourceBytes: new Uint8Array(0),
      })
    ).rejects.toBeInstanceOf(UnsupportedMediaImageError);
    expect(images.info).not.toHaveBeenCalled();
  });

  it.each([
    ["width", { ...JPEG_4000, width: 0 }],
    ["height", { ...JPEG_4000, height: 0 }],
  ])(
    "refuses a source whose %s is zero as an unsupported image",
    async (_name, decoded) => {
      const images = binding({ decoded, output: WEBP_OUT });

      await expect(
        processMediaImage({
          crop: FULL_CROP,
          images,
          sourceBytes: new Uint8Array([1, 2, 3]),
        })
      ).rejects.toBeInstanceOf(UnsupportedMediaImageError);
      expect(images.input).not.toHaveBeenCalled();
    }
  );

  it("refuses a failed provider response even when it carries a body", async () => {
    const images = binding({
      decoded: JPEG_4000,
      output: WEBP_OUT,
      response: () =>
        new Response(new Uint8Array([82, 73, 70, 70]), {
          headers: WEBP_HEADERS,
          status: 500,
        }),
    });

    await expect(
      processMediaImage({
        crop: FULL_CROP,
        images,
        sourceBytes: new Uint8Array([1, 2, 3]),
      })
    ).rejects.toBeInstanceOf(MediaImageProcessingError);
  });

  it("refuses an empty output instead of storing a zero-byte image", async () => {
    const images = binding({
      decoded: JPEG_4000,
      output: WEBP_OUT,
      response: () =>
        new Response(new Uint8Array(0), { headers: WEBP_HEADERS }),
    });

    await expect(
      processMediaImage({
        crop: FULL_CROP,
        images,
        sourceBytes: new Uint8Array([1, 2, 3]),
      })
    ).rejects.toBeInstanceOf(MediaImageProcessingError);
  });
});

describe("processMediaDerivative limits", () => {
  it("accepts a source of exactly the input limit", async () => {
    const images = binding({ decoded: WEBP_SOURCE, output: WEBP_SOURCE });

    const result = await processMediaDerivative({
      images,
      maxEdge: 320,
      sourceBytes: new Uint8Array(MAX_MEDIA_INPUT_BYTES),
    });

    expect(result.byteLength).toBe(4);
  });

  it("keeps a source smaller than the derivative at its own size", async () => {
    const images = binding({ decoded: WEBP_SOURCE, output: WEBP_SOURCE });

    const result = await processMediaDerivative({
      images,
      maxEdge: 320,
      sourceBytes: new Uint8Array([1, 2, 3]),
    });

    expect(result.width).toBe(200);
    expect(result.height).toBe(100);
  });

  it("refuses a source whose width is zero", async () => {
    const images = binding({
      decoded: { ...WEBP_SOURCE, width: 0 },
      output: WEBP_SOURCE,
    });

    await expect(
      processMediaDerivative({
        images,
        maxEdge: 320,
        sourceBytes: new Uint8Array([1, 2, 3]),
      })
    ).rejects.toBeInstanceOf(UnsupportedMediaImageError);
    expect(images.input).not.toHaveBeenCalled();
  });

  it("refuses a failed provider response even when it carries a body", async () => {
    const images = binding({
      decoded: WEBP_SOURCE,
      output: WEBP_SOURCE,
      response: () =>
        new Response(new Uint8Array([82, 73, 70, 70]), {
          headers: WEBP_HEADERS,
          status: 500,
        }),
    });

    await expect(
      processMediaDerivative({
        images,
        maxEdge: 320,
        sourceBytes: new Uint8Array([1, 2, 3]),
      })
    ).rejects.toBeInstanceOf(MediaImageProcessingError);
  });
});
