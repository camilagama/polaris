import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PageLoading } from "./page-loading";

const SURFACE_CLASSES = [
  "rounded-xl",
  "shadow-xs",
  "ring-1",
  "ring-foreground/[0.06]",
  "dark:shadow-[inset_0_1px_0_var(--card-glow)]",
] as const;

const CARD_SOURCE = readFileSync(
  fileURLToPath(new URL("../ui/card.tsx", import.meta.url)),
  "utf8"
);

const SURFACE_LITERAL = /const CARD_SURFACE =\s*"([^"]+)"/;
const CARD_TAG = /<div class="([^"]*\bbg-card\b[^"]*)"/;
const SPACES = /\s+/;

function classesOf(html: string): string[] {
  return html.match(CARD_TAG)?.[1]?.split(SPACES) ?? [];
}

function missingFrom(classes: readonly string[]): string[] {
  return SURFACE_CLASSES.filter((name) => !classes.includes(name));
}

describe("PageLoading", () => {
  it("says the wait to the screen reader only, as a status, with the skeleton as the picture", () => {
    const html = renderToStaticMarkup(<PageLoading />);
    expect(html).toContain('role="status"');
    expect(html).toContain('<p class="sr-only">Carregando…</p>');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('data-slot="skeleton"');
  });

  it("keeps the given label as the same hidden line", () => {
    const html = renderToStaticMarkup(
      <PageLoading label="Carregando sua loja…" />
    );
    expect(html).toContain('<p class="sr-only">Carregando sua loja…</p>');
  });

  it("draws the line when there is no skeleton, because then it is the only thing on the screen", () => {
    const html = renderToStaticMarkup(
      <PageLoading label="Não disponível" skeleton={false} />
    );
    expect(html).toContain(
      '<p class="text-muted-foreground">Não disponível</p>'
    );
    expect(html).not.toContain("sr-only");
    expect(html).not.toContain('data-slot="skeleton"');
  });

  it("draws the skeleton card on the surface of Card, glow of the dark theme included", () => {
    const surface = CARD_SOURCE.match(SURFACE_LITERAL)?.[1];
    expect(surface).toBeDefined();
    const surfaceClasses = (surface ?? "").split(SPACES);
    expect(missingFrom(surfaceClasses)).toEqual([]);

    const html = renderToStaticMarkup(<PageLoading />);
    expect(missingFrom(classesOf(html))).toEqual([]);
  });

  it("names the class that is missing when the skeleton card loses the glow", () => {
    const html = renderToStaticMarkup(<PageLoading />).replace(
      " dark:shadow-[inset_0_1px_0_var(--card-glow)]",
      ""
    );
    expect(missingFrom(classesOf(html))).toEqual([
      "dark:shadow-[inset_0_1px_0_var(--card-glow)]",
    ]);
  });
});
