import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PageLoading } from "./page-loading";

const SKELETON_CARD = /<div [^>]*data-block="plain"[^>]*>/;

describe("o esqueleto de PageLoading", () => {
  it("desenha o cartão com o Block, o mesmo das telas que chegam", () => {
    const html = renderToStaticMarkup(<PageLoading />);
    expect(html).toMatch(SKELETON_CARD);
    expect(html).toContain('data-slot="card"');
  });

  it("sem esqueleto, não desenha cartão", () => {
    const html = renderToStaticMarkup(<PageLoading skeleton={false} />);
    expect(html).not.toContain("data-block");
  });
});
