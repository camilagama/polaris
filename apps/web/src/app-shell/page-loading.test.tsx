import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CARD_SURFACE } from "@/ui/card";
import { PageLoading } from "./page-loading";

const SKELETON_LEAVES_OUT = [
  // The rows are skeleton shapes, not content that could spill past the rounded corners.
  "overflow-hidden",
  // No text is drawn in the card, so neither the size nor the color of text has anything to apply to.
  "text-card-foreground",
  "text-sm",
] as const;

const CARD_TAG = /<div class="([^"]*\bbg-card\b[^"]*)"/;
const SPACES = /\s+/;

function classesOf(html: string): string[] {
  return html.match(CARD_TAG)?.[1]?.split(SPACES) ?? [];
}

function missingFrom(
  surface: string,
  classes: readonly string[],
  leftOut: readonly string[] = SKELETON_LEAVES_OUT
): string[] {
  return surface
    .split(SPACES)
    .filter((name) => !(leftOut.includes(name) || classes.includes(name)));
}

function staleExceptions(
  surface: string,
  classes: readonly string[],
  leftOut: readonly string[] = SKELETON_LEAVES_OUT
): string[] {
  const names = surface.split(SPACES);
  return leftOut.filter(
    (name) => !names.includes(name) || classes.includes(name)
  );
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

  it("draws the skeleton card with every class of the Card surface, but the ones it leaves out on purpose", () => {
    const html = renderToStaticMarkup(<PageLoading />);
    expect(classesOf(html)).toContain("bg-card");
    expect(missingFrom(CARD_SURFACE, classesOf(html))).toEqual([]);
  });

  it("fails on an exception that the Card surface no longer has or that the skeleton card now carries", () => {
    const classes = classesOf(renderToStaticMarkup(<PageLoading />));
    expect(staleExceptions(CARD_SURFACE, classes)).toEqual([]);
    expect(staleExceptions("rounded-xl text-sm", classes)).toEqual([
      "overflow-hidden",
      "text-card-foreground",
    ]);
    expect(staleExceptions(CARD_SURFACE, [...classes, "text-sm"])).toEqual([
      "text-sm",
    ]);
  });

  it("names the class that is missing when the skeleton card loses the glow", () => {
    const html = renderToStaticMarkup(<PageLoading />).replace(
      " dark:shadow-[inset_0_1px_0_var(--card-glow)]",
      ""
    );
    expect(missingFrom(CARD_SURFACE, classesOf(html))).toEqual([
      "dark:shadow-[inset_0_1px_0_var(--card-glow)]",
    ]);
  });

  it("names a class that the Card surface gains and the skeleton card does not have", () => {
    const html = renderToStaticMarkup(<PageLoading />);
    expect(
      missingFrom(`${CARD_SURFACE} backdrop-blur-sm`, classesOf(html))
    ).toEqual(["backdrop-blur-sm"]);
  });
});
