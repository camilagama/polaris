import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  DECIMAL_COMMA_PULL_EM,
  decimalCommaPullEm,
  Figure,
  TightDecimal,
} from "./figure";

/** What a reader gets from the markup: its text, with no tags. */
const textOf = (markup: string) =>
  markup
    .split("<")
    .map((piece) => piece.slice(piece.indexOf(">") + 1))
    .join("");

describe("Figure", () => {
  it("writes the number as it is, in the mono face with equal digits and in one line", () => {
    const markup = renderToStaticMarkup(<Figure>1.234</Figure>);
    expect(markup).toContain(">1.234<");
    expect(markup).toContain("font-mono");
    expect(markup).toContain("tabular-nums");
    expect(markup).toContain("whitespace-nowrap");
    expect(markup).toContain('data-figure=""');
  });

  it("aligns to the end only when asked, and keeps the caller's class", () => {
    expect(renderToStaticMarkup(<Figure>3</Figure>)).not.toContain(
      "text-right"
    );
    const markup = renderToStaticMarkup(
      <Figure align="end" className="text-support">
        45,0%
      </Figure>
    );
    expect(markup).toContain("block");
    expect(markup).toContain("text-right");
    expect(markup).toContain("text-support");
  });
});

describe("TightDecimal", () => {
  it("puts the decimal comma in its own pulled-in box and keeps the text", () => {
    const markup = renderToStaticMarkup(<TightDecimal text="53,4%" />);
    expect(markup).toBe(
      '53<span class="-ml-[0.15em] [letter-spacing:-0.15em]" data-decimal-comma="">,</span>4%'
    );
    expect(textOf(markup)).toBe("53,4%");
  });

  it("leaves a text with no comma as it is", () => {
    expect(renderToStaticMarkup(<TightDecimal text="100%" />)).toBe("100%");
  });

  it("takes the pull of the class from one number, and the width of the text from the same", () => {
    expect(`-ml-[${DECIMAL_COMMA_PULL_EM}em]`).toBe("-ml-[0.15em]");
    expect(`[letter-spacing:-${DECIMAL_COMMA_PULL_EM}em]`).toBe(
      "[letter-spacing:-0.15em]"
    );
    expect(decimalCommaPullEm("53,4%")).toBeCloseTo(0.3, 10);
    expect(decimalCommaPullEm("R$ 12", 0.72)).toBe(0);
  });
});
