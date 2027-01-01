import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StockActionStrip } from "./stock-action-strip";
import type { StockAttentionLink } from "./stock-list-model";

const noop = () => undefined;
const ANCHOR = /<a[^>]*>(.*?)<\/a>/;
const NBSP = "\u00a0";
const SEPARATOR_AND_LINK = /·\u00a0<a[^>]*href="([^"]*)"/g;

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
    ["1 item sem saldo", `1${NBSP}item sem saldo`],
    [
      "100 ou mais itens com saldo baixo",
      `100${NBSP}ou${NBSP}mais${NBSP}itens com saldo baixo`,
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

  it.each([
    ["1 item sem saldo", "3 com saldo baixo", "1 sem custo"],
    [
      "100 ou mais itens sem saldo",
      "100 ou mais com saldo baixo",
      "100 ou mais sem custo",
    ],
  ])(
    "glues each '·' to the link after %s, and writes none before it",
    (...texts) => {
      const [withoutStock = "", lowStock = "", unknownCost = ""] = texts;
      const html = renderToStaticMarkup(
        <StockActionStrip
          links={[
            { href: "/a", id: "without-stock", text: withoutStock },
            { href: "/b", id: "low-stock", text: lowStock },
            { href: "/c", id: "unknown-cost", text: unknownCost },
          ]}
          onApply={noop}
          unavailable={false}
        />
      );
      const glued = [...html.matchAll(SEPARATOR_AND_LINK)].map(
        ([, href]) => href
      );
      expect(glued).toEqual(["/b", "/c"]);
      expect(html.split("·")).toHaveLength(3);
    }
  );

  it("leaves a long first link with a count below the cap as inline text beside its '·'", () => {
    const html = renderToStaticMarkup(
      <StockActionStrip
        links={[
          { href: "/a", id: "low-stock", text: "3 itens com saldo baixo" },
          { href: "/b", id: "unknown-cost", text: "1 sem custo" },
        ]}
        onApply={noop}
        unavailable={false}
      />
    );
    expect(html).not.toContain("inline-block");
  });

  it("never puts nowrap on a long link or on a wrapper", () => {
    const html = renderToStaticMarkup(
      <StockActionStrip
        links={[
          {
            href: "/inventory?filtro=saldo-baixo",
            id: "low-stock",
            text: "100 ou mais itens com saldo baixo",
          },
        ]}
        onApply={noop}
        unavailable={false}
      />
    );
    expect(html).not.toContain("whitespace-nowrap");
  });

  it.each([
    ["100 ou mais sem custo", true],
    ["1 item com saldo baixo", false],
  ])("keeps %s in one line only up to 21 characters", (text, unbroken) => {
    const html = renderToStaticMarkup(
      <StockActionStrip
        links={[{ href: "/inventory", id: "unknown-cost", text }]}
        onApply={noop}
        unavailable={false}
      />
    );
    expect(html.includes("whitespace-nowrap")).toBe(unbroken);
  });
});
