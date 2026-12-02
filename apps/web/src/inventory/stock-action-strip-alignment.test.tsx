import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StockActionStrip } from "./stock-action-strip";

const noop = () => undefined;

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
});
