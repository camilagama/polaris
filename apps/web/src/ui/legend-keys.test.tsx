import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HatchKey, LegendKey } from "./legend-keys";

const html = (node: React.ReactNode) => renderToStaticMarkup(node);
const LINE_TAGS = /<line\b[^>]*>/g;
const STROKE_WIDTH = /stroke-width="([^"]*)"/;
const STROKE_DASH = /stroke-dasharray="([^"]*)"/;
const STROKE = /stroke="([^"]*)"/;

describe("LegendKey", () => {
  it("draws one round line in the color it is given", () => {
    const markup = html(<LegendKey color="var(--chart-sales)" />);
    const lines = markup.match(LINE_TAGS) ?? [];
    expect(lines).toHaveLength(1);
    expect(lines[0]?.match(STROKE)?.[1]).toBe("var(--chart-sales)");
    expect(lines[0]?.match(STROKE_WIDTH)?.[1]).toBe("2");
    expect(lines[0]).toContain('stroke-linecap="round"');
    expect(markup).toContain('aria-hidden="true"');
  });

  it("has no dash without the prop and the one it is given with it", () => {
    expect(html(<LegendKey color="red" />)).not.toContain("stroke-dasharray");
    const dashed = html(<LegendKey color="red" dash="4 3" />);
    expect(dashed.match(STROKE_DASH)?.[1]).toBe("4 3");
  });
});

describe("HatchKey", () => {
  it("draws four lines at 45° over a tinted square", () => {
    const markup = html(<HatchKey />);
    expect(markup.match(LINE_TAGS)).toHaveLength(4);
    expect(markup).toContain('fill-opacity="0.08"');
    expect(markup).toContain('stroke="var(--chart-unknown)"');
  });

  it("is 1.6 thick without the prop", () => {
    const widths = (html(<HatchKey />).match(LINE_TAGS) ?? []).map(
      (line) => line.match(STROKE_WIDTH)?.[1]
    );
    expect(widths).toEqual(["1.6", "1.6", "1.6", "1.6"]);
  });

  it("is as thick as it is asked", () => {
    const widths = (
      html(<HatchKey strokeWidth={2} />).match(LINE_TAGS) ?? []
    ).map((line) => line.match(STROKE_WIDTH)?.[1]);
    expect(widths).toEqual(["2", "2", "2", "2"]);
  });
});
