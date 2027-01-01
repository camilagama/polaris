import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { STOCK_ROW_CLASS, StockRowSkeleton } from "./stock-row-skeleton";

const BAR = /data-slot="skeleton"/g;
const FALSE_CONTROL = /<(?:a|button|input|select|textarea)\b|tabindex|role=/;
/** In static markup, words can only stand between the end of a tag and the start of the next. */
const TEXT = />[^<]+</;
/** Name, support line, two labels, two values and the strip of buttons. */
const BARS_WITHOUT_PHOTO = 7;

const bars = (html: string) => [...html.matchAll(BAR)].length;

describe("StockRowSkeleton", () => {
  const without = renderToStaticMarkup(<StockRowSkeleton thumbs={false} />);
  const withPhoto = renderToStaticMarkup(<StockRowSkeleton thumbs />);

  it("is hidden from the screen reader, with no text and nothing to focus", () => {
    for (const html of [without, withPhoto]) {
      expect(html.startsWith('<div aria-hidden="true"')).toBe(true);
      expect(html).not.toMatch(TEXT);
      expect(html).not.toMatch(FALSE_CONTROL);
    }
  });

  it("draws the bars of the ready row, and the 40 px square only with a photo", () => {
    expect(bars(without)).toBe(BARS_WITHOUT_PHOTO);
    expect(bars(withPhoto)).toBe(BARS_WITHOUT_PHOTO + 1);
    expect(without).not.toContain("height:40px");
    expect(withPhoto).toContain("height:40px;width:40px");
  });

  it("stands on the grid of the ready row", () => {
    expect(without).toContain(`class="${STOCK_ROW_CLASS.grid}"`);
    expect(without).toContain(`class="${STOCK_ROW_CLASS.values}"`);
    expect(without).toContain(`class="${STOCK_ROW_CLASS.lead}"`);
    expect(withPhoto).toContain(`class="${STOCK_ROW_CLASS.leadWithPhoto}"`);
    expect(withPhoto).toContain(`class="${STOCK_ROW_CLASS.photo}"`);
  });
});
