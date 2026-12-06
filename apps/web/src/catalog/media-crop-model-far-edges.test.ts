import { describe, expect, it } from "vitest";
import { adjustCropWithKey } from "./media-crop-model";

/** The far edge each arrow key stops at on the crop area. The areas are written by hand. */
const NO_KEYS = { alt: false, shift: false };

describe("an arrow key against the far edge of the image", () => {
  it("stops a moved area at the bottom edge", () => {
    const moved = adjustCropWithKey(
      { height: 0.5, width: 0.5, x: 0.25, y: 0.5 },
      "ArrowDown",
      { alt: false, shift: true }
    );

    expect(moved.y).toBe(0.5);
  });

  it("stops the top edge one step short of the bottom edge when the area shrinks from the top", () => {
    const shrunk = adjustCropWithKey(
      { height: 0.03, width: 1, x: 0, y: 0.5 },
      "ArrowDown",
      { alt: true, shift: false }
    );

    expect(shrunk.height).toBeCloseTo(0.01, 10);
    expect(shrunk.y).toBeCloseTo(0.52, 10);
  });

  it("stops the width at the right edge of the image", () => {
    const grown = adjustCropWithKey(
      { height: 1, width: 0.24, x: 0.75, y: 0 },
      "ArrowRight",
      NO_KEYS
    );

    expect(grown.width).toBeCloseTo(0.25, 10);
  });

  it("stops the height at the bottom edge of the image", () => {
    const grown = adjustCropWithKey(
      { height: 0.24, width: 1, x: 0, y: 0.75 },
      "ArrowDown",
      NO_KEYS
    );

    expect(grown.height).toBeCloseTo(0.25, 10);
  });
});
