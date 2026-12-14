import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { decimalCommaPullEm } from "./figure";
import { HeroPercent, PERCENT_SIGN_EM } from "./kpi-card";
import { MONO_ADVANCE_EM } from "./money";

const FIT_IN_CQW = /min\(var\(--text-value-lg\), ([\d.]+)cqw\)/;
const AREA_PX = 136;
const LARGE_PX = 26;
const FLOOR_PX = 14;

const sized = (text: string) =>
  renderToStaticMarkup(<HeroPercent text={text} tile />);
const fit = (markup: string) => Number(FIT_IN_CQW.exec(markup)?.[1]);

const sizeIn = (text: string, areaPx: number) =>
  Math.max(FLOOR_PX, Math.min(LARGE_PX, (fit(sized(text)) / 100) * areaPx));

const widthAt = (text: string, areaPx: number) => {
  const figure = text.replace("%", "");
  const em =
    (figure.length + PERCENT_SIGN_EM) * MONO_ADVANCE_EM -
    decimalCommaPullEm(figure);
  return em * sizeIn(text, areaPx);
};

describe("HeroPercent of a tile", () => {
  it("shrinks the letter for a long percent and keeps the token for a short one", () => {
    expect(fit(sized("-5.540,38%"))).toBeLessThan(fit(sized("41,2%")));
    expect(sizeIn("41,2%", AREA_PX)).toBe(LARGE_PX);
    expect(sizeIn("-5.540,38%", AREA_PX)).toBeLessThan(LARGE_PX);
  });

  it("fits the long percent whole in the area of 136 px, and in 117 px, above the floor of 14 px", () => {
    for (const area of [AREA_PX, 117]) {
      expect(widthAt("−5.540,38%", area)).toBeLessThanOrEqual(area);
      expect(sizeIn("−5.540,38%", area)).toBeGreaterThanOrEqual(FLOOR_PX);
    }
  });

  it("counts the sign, the digits, the comma and the % in the width", () => {
    expect(fit(sized("−5.540,38%"))).toBeLessThan(fit(sized("5.540,38%")));
    expect(fit(sized("12,5%"))).toBeLessThan(fit(sized("1,5%")));
  });

  it("puts a floor of 14 px under the size, and no one-line break", () => {
    const markup = sized("−5.540,38%");
    expect(markup).toContain(`text-[${PERCENT_SIGN_EM}em]`);
    expect(markup).toContain("max(0.875rem");
    expect(markup).toContain("whitespace-nowrap");
  });

  it("is not sized when it is not a tile's, nor when there is no percent", () => {
    expect(renderToStaticMarkup(<HeroPercent text="41,2%" />)).not.toContain(
      "cqw"
    );
    expect(
      renderToStaticMarkup(<HeroPercent text={null} tile />)
    ).not.toContain("cqw");
  });

  it("reads the same text for a screen reader, sized or not", () => {
    const text = (markup: string) =>
      markup
        .split("<")
        .map((piece) => piece.slice(piece.indexOf(">") + 1))
        .join("");
    expect(text(sized("−5.540,38%"))).toBe("−5.540,38%");
    expect(sized("−5.540,38%")).not.toContain("aria-label");
  });
});
