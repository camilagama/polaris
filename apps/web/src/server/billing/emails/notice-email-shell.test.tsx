import { render } from "react-email";
import { describe, expect, it } from "vitest";
import { NoticeEmailShell } from "./billing-notice-email";

const PREVIEW = "Texto de prévia do aviso";
const HEADING = "Título do aviso";
const CHILD = "Conteúdo do aviso";

const RE_H1 = /<h1[^>]*>Polaris<\/h1>/;
const RE_H2 = /<h2([^>]*)>([^<]*)<\/h2>/;
const RE_CONTAINER = /<table[^>]*max-width:560px[^>]*>([\s\S]*)<\/table>/;
const RE_HTML = /<html[^>]*>/;

function renderShell() {
  return render(
    <NoticeEmailShell heading={HEADING} preview={PREVIEW}>
      <p>{CHILD}</p>
    </NoticeEmailShell>
  );
}

describe("NoticeEmailShell", () => {
  it("declares the language and the direction of the document", async () => {
    const html = await renderShell();
    const tag = RE_HTML.exec(html)?.[0] ?? "";
    expect(tag).toContain('lang="pt-BR"');
    expect(tag).toContain('dir="ltr"');
  });

  it("puts the brand in the h1", async () => {
    expect(await renderShell()).toMatch(RE_H1);
  });

  it("breaks a long word in the h2 so the heading never leaves the column", async () => {
    const h2 = RE_H2.exec(await renderShell());
    expect(h2?.[2]).toBe(HEADING);
    expect(h2?.[1]).toContain("overflow-wrap:anywhere");
    expect(h2?.[1]).toContain("line-height:26px");
  });

  it("carries the preview text", async () => {
    const html = await renderShell();
    expect(html).toContain(PREVIEW);
    expect(html.indexOf(PREVIEW)).toBeLessThan(html.indexOf("<h1"));
  });

  it("renders the child inside the 560 px container, after the heading", async () => {
    const html = await renderShell();
    const container = RE_CONTAINER.exec(html)?.[1] ?? "";
    expect(container).toContain(CHILD);
    expect(container.indexOf(HEADING)).toBeLessThan(container.indexOf(CHILD));
    expect(html.indexOf(CHILD)).toBe(html.lastIndexOf(CHILD));
  });
});
