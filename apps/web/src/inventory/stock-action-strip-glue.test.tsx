import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StockActionStrip } from "./stock-action-strip";
import type { StockAttentionLink } from "./stock-list-model";

const noop = () => undefined;
const ANCHOR = /<a[^>]*>(.*?)<\/a>/;
const NBSP = "\u00a0";

function linkText(text: string) {
  const link: StockAttentionLink = {
    href: "/inventory?filtro=sem-saldo",
    id: "without-stock",
    text,
  };
  const html = renderToStaticMarkup(
    <StockActionStrip links={[link]} onApply={noop} unavailable={false} />
  );
  return ANCHOR.exec(html)?.[1];
}

describe("StockActionStrip link text", () => {
  it.each([
    ["1 variante sem saldo", `1${NBSP}variante sem saldo`],
    [
      "100 ou mais variantes com saldo baixo",
      `100${NBSP}ou${NBSP}mais${NBSP}variantes com saldo baixo`,
    ],
    ["3 com saldo baixo", `3${NBSP}com saldo baixo`],
    ["100 ou mais sem custo", `100${NBSP}ou${NBSP}mais${NBSP}sem custo`],
  ])("sticks only the count to the next word in %s", (text, expected) => {
    expect(linkText(text)).toBe(expected);
  });

  it("reads the same text once the no-break spaces are plain spaces", () => {
    expect(linkText("3 com saldo baixo")?.replaceAll(NBSP, " ")).toBe(
      "3 com saldo baixo"
    );
  });

  it("leaves a text without a count as it came", () => {
    expect(linkText("sem saldo")).toBe("sem saldo");
  });

  it("never puts nowrap on the link or on a wrapper", () => {
    const html = renderToStaticMarkup(
      <StockActionStrip
        links={[
          {
            href: "/inventory?filtro=saldo-baixo",
            id: "low-stock",
            text: "100 ou mais variantes com saldo baixo",
          },
        ]}
        onApply={noop}
        unavailable={false}
      />
    );
    expect(html).not.toContain("whitespace-nowrap");
  });
});
