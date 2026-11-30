import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Brand } from "./logo";

const GAP_2 = /\bgap-2\b/;

describe("Brand", () => {
  it("draws the compact variant with a 20 px mark, gap-2 and the name at 14 px in 600", () => {
    const html = renderToStaticMarkup(<Brand href="/" variant="compact" />);
    expect(html).toContain('<a class="');
    expect(html).toContain('href="/"');
    expect(html).toMatch(GAP_2);
    expect(html).toContain("text-sm font-semibold");
    expect(html).toContain("touch-hit");
    expect(html).toContain("focus-ring");
    expect(html).toContain('<svg aria-hidden="true" class="size-5"');
    expect(html).toContain("<span>Polaris</span>");
  });

  it("draws the large variant with a 24 px mark and the name in text-heading", () => {
    const html = renderToStaticMarkup(<Brand href="/entrar" variant="large" />);
    expect(html).toContain('<svg aria-hidden="true" class="size-6"');
    expect(html).toContain("text-heading");
    expect(html).not.toContain("text-sm");
    expect(html).toMatch(GAP_2);
  });

  it("is a paragraph without a link when it has no href", () => {
    const html = renderToStaticMarkup(<Brand variant="large" />);
    expect(html.startsWith('<p class="')).toBe(true);
    expect(html).not.toContain("<a");
    expect(html).not.toContain("touch-hit");
    expect(html).toContain("Polaris");
  });

  it("passes the class of the name, so a place can keep it for the screen reader only", () => {
    const html = renderToStaticMarkup(
      <Brand href="/" nameClassName="sr-only" variant="compact" />
    );
    expect(html).toContain('<span class="sr-only">Polaris</span>');
  });
});
