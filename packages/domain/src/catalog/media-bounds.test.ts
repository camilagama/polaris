import { describe, expect, it } from "vitest";
import {
  cropRectToPixels,
  InvalidMediaCropError,
  UnsupportedMediaImageError,
  validateMediaImageSource,
  validateNormalizedMediaCropRect,
} from "./media";

describe("a crop checked before the size of the image is known", () => {
  it("refuses a crop that is nothing at all", () => {
    expect(() => validateNormalizedMediaCropRect(null)).toThrow(
      InvalidMediaCropError
    );
  });

  it("refuses a crop with no width and one with no height", () => {
    expect(() =>
      validateNormalizedMediaCropRect({ height: 0.5, width: 0, x: 0, y: 0 })
    ).toThrow(InvalidMediaCropError);
    expect(() =>
      validateNormalizedMediaCropRect({ height: 0, width: 0.5, x: 0, y: 0 })
    ).toThrow(InvalidMediaCropError);
  });

  it("refuses a crop that goes past the right edge, and takes one that ends on it", () => {
    expect(() =>
      validateNormalizedMediaCropRect({ height: 0.5, width: 0.6, x: 0.6, y: 0 })
    ).toThrow(InvalidMediaCropError);
    expect(
      validateNormalizedMediaCropRect({ height: 0.5, width: 0.5, x: 0.5, y: 0 })
    ).toEqual({ height: 0.5, width: 0.5, x: 0.5, y: 0 });
  });
});

describe("a crop in pixels", () => {
  const source = { height: 100, width: 100 };

  it("refuses a crop too thin to hold one pixel, in width and in height", () => {
    expect(() =>
      cropRectToPixels({ height: 0.5, width: 1e-12, x: 0, y: 0 }, source)
    ).toThrow(InvalidMediaCropError);
    expect(() =>
      cropRectToPixels({ height: 1e-12, width: 0.5, x: 0, y: 0 }, source)
    ).toThrow(InvalidMediaCropError);
  });
});

describe("the file of an image", () => {
  it("refuses a file with nothing in it", () => {
    expect(() =>
      validateMediaImageSource({ byteLength: 0, contentType: "image/png" })
    ).toThrow(UnsupportedMediaImageError);
  });

  it("takes the type as the browser wrote it, with spaces and capitals", () => {
    expect(() =>
      validateMediaImageSource({ byteLength: 1000, contentType: " IMAGE/PNG " })
    ).not.toThrow();
  });
});
