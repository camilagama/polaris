import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { StockActionStrip } from "./stock-action-strip";

const noop = () => undefined;
const CLASS_ATTRIBUTE = /class="([^"]*)"/;

describe("StockActionStrip alignment", () => {
  it("centers the label and the links on one line, with the icon back at its own height", () => {
    const html = renderToStaticMarkup(
      <StockActionStrip
        links={[
          {
            href: "/inventory?filtro=sem-saldo",
            id: "without-stock",
            text: "1 variante sem saldo",
          },
        ]}
        onApply={noop}
        unavailable={false}
      />
    );
    const slotAt = html.indexOf('data-slot="action-strip"');
    expect(slotAt).toBeGreaterThan(0);
    const openTag = html.slice(0, slotAt);
    expect(openTag).toContain("items-center");
    expect(openTag).not.toContain("items-baseline");
    expect(html).toContain("[&amp;_svg]:translate-y-0");
  });

  it("takes the width of the list frame on the strip itself, with no wrapper", () => {
    const html = renderToStaticMarkup(
      <StockActionStrip
        links={[
          {
            href: "/inventory?filtro=sem-saldo",
            id: "without-stock",
            text: "1 variante sem saldo",
          },
        ]}
        onApply={noop}
        unavailable={false}
      />
    );
    expect(html.startsWith("<div")).toBe(true);
    const openTag = html.slice(0, html.indexOf(">") + 1);
    expect(openTag).toContain('data-slot="action-strip"');
    expect(openTag.match(CLASS_ATTRIBUTE)?.[1]?.split(" ")).toContain(
      REGISTRY_LIST_WIDTH
    );
  });
});
