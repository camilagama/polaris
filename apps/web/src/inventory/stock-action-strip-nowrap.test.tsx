import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StockActionStrip } from "./stock-action-strip";
import type { StockAttentionLink } from "./stock-list-model";

const noop = () => undefined;
const ANCHOR = /<a[^>]*>(.*?)<\/a>/;
const NOWRAP_SPAN = /<span class="whitespace-nowrap">(.*?)<\/span>/;
const NOWRAP_ON_ANCHOR = /<a[^>]*whitespace-nowrap/;

function draw(text: string) {
  const link: StockAttentionLink = {
    href: "/inventory?filtro=sem-saldo",
    id: "without-stock",
    text,
  };
  return renderToStaticMarkup(
    <StockActionStrip links={[link]} onApply={noop} unavailable={false} />
  );
}

function split(html: string) {
  const match = ANCHOR.exec(html);
  const inner = match?.[1] ?? "";
  const span = NOWRAP_SPAN.exec(inner);
  return {
    nowrap: span?.[1] ?? null,
    rest: span ? inner.replace(span[0], "") : inner,
  };
}

describe("StockActionStrip link text", () => {
  it.each([
    ["1 variante sem saldo", "1 variante", " sem saldo"],
    [
      "100 ou mais variantes com saldo baixo",
      "100 ou mais variantes",
      " com saldo baixo",
    ],
    ["3 com saldo baixo", "3 com", " saldo baixo"],
    ["100 ou mais sem custo", "100 ou mais sem", " custo"],
  ])("sticks only the count to the next word in %s", (text, nowrap, rest) => {
    expect(split(draw(text))).toEqual({ nowrap, rest });
  });

  it("leaves a text without a count unwrapped", () => {
    expect(split(draw("sem saldo"))).toEqual({
      nowrap: null,
      rest: "sem saldo",
    });
  });

  it("never puts nowrap on the whole link", () => {
    expect(draw("100 ou mais variantes com saldo baixo")).not.toMatch(
      NOWRAP_ON_ANCHOR
    );
  });
});
