import { describe, expect, it } from "vitest";
import { adjustCropWithKey, describeCrop } from "./media-crop-model";

const NO_MODIFIER = { alt: false, shift: false };

describe("the crop from the keyboard, height floor", () => {
  it("never shrinks the height below the minimum with Up", () => {
    const next = adjustCropWithKey(
      { height: 0.03, width: 1, x: 0, y: 0 },
      "ArrowUp",
      NO_MODIFIER
    );
    expect(next.height).toBeCloseTo(0.01, 10);
  });
});

describe("the crop in words", () => {
  it("rounds each share to the nearest percent", () => {
    expect(
      describeCrop({ height: 0.996, width: 0.994, x: 0.006, y: 0.004 })
    ).toBe(
      "Recorte: 99% da largura por 100% da altura, a 1% da borda esquerda e 0% do topo."
    );
  });
});
