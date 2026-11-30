import { describe, expect, it } from "vitest";
import { describeCrop } from "./media-crop-model";

const IN_PERCENT = /^Recorte: \d+% da largura por /;
const whole = { height: 1, width: 1, x: 0, y: 0 };

describe("the description of the crop", () => {
  it("says a crop that starts at x = 0 but not at the top is a part of the image", () => {
    expect(describeCrop({ height: 0.5, width: 0.5, x: 0, y: 0.25 })).toBe(
      "Recorte: 50% da largura por 50% da altura, a 0% da borda esquerda e 25% do topo."
    );
  });

  it.each([
    ["x", { ...whole, width: 0.75, x: 0.25 }],
    ["y", { ...whole, height: 0.75, y: 0.25 }],
    ["width", { ...whole, width: 0.75 }],
    ["height", { ...whole, height: 0.75 }],
  ])(
    "describes in percent a crop that differs from the whole image only in %s",
    (_field, crop) => {
      expect(describeCrop(crop)).not.toBe("Recorte: imagem inteira.");
      expect(describeCrop(crop)).toMatch(IN_PERCENT);
    }
  );

  it("says the whole image only for the full rectangle", () => {
    expect(describeCrop(whole)).toBe("Recorte: imagem inteira.");
  });
});
