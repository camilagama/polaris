import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Figure } from "./figure";
import { Progress, ProgressValue } from "./progress";

const FIGURE_PERCENT =
  /<span class="whitespace-nowrap font-mono tabular-nums" data-figure="">53%<\/span>/;
const EMPTY_VALUE = /class="[^"]*">\s*<\/span>$/;
const VALUE_SPAN = /<span[^>]*data-slot="progress-value".*?<\/span>(<\/span>)?/;
const VALUE_CLASS = "ml-auto text-muted-foreground text-sm";

function valueMarkup(node: React.ReactNode, value: number | null) {
  const html = renderToStaticMarkup(<Progress value={value}>{node}</Progress>);
  return html.match(VALUE_SPAN)?.[0] ?? "";
}

describe("ProgressValue", () => {
  it("without a child writes the percent with Figure, keeping the size, the muted color and ml-auto", () => {
    const html = valueMarkup(<ProgressValue />, 53.4);
    expect(html).toContain(`class="${VALUE_CLASS}"`);
    expect(html).toMatch(FIGURE_PERCENT);
  });

  it("writes nothing for an indeterminate bar", () => {
    const html = valueMarkup(<ProgressValue />, null);
    expect(html).not.toContain("data-figure");
    expect(html).toMatch(EMPTY_VALUE);
  });

  it("with a child keeps the child's markup and adds no Figure of its own", () => {
    const html = valueMarkup(
      <ProgressValue className="font-medium text-foreground">
        {() => <Figure>53,4%</Figure>}
      </ProgressValue>,
      53.4
    );
    expect(html.match(/data-figure/g)).toHaveLength(1);
    expect(html).toContain("53,4%");
    expect(html).toContain("ml-auto");
    expect(html).toContain("font-medium");
  });

  it("with a child that is plain text does not wrap it in Figure", () => {
    const html = valueMarkup(
      <ProgressValue>{(text) => `${text} da meta`}</ProgressValue>,
      53.4
    );
    expect(html).not.toContain("data-figure");
    expect(html).toContain("da meta");
  });
});
