import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * What the stylesheet of the public catalog keeps from the UI review: a text check of the rules that a browser
 * test cannot see all of (a media query that no test viewport reaches, a motion rule). Read through the URL of the
 * file, so it works wherever the repository sits.
 */
const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");

const ASK_STICKY = /\.ask\s*\{[^}]*position:\s*sticky[^}]*bottom:\s*0/;
const ASK_BACKGROUND = /\.ask\s*\{[^}]*background:\s*var\(--background\)/;
const INFO_COLUMN = /\.product-info\s*\{[^}]*grid-column:\s*2/;
const PRODUCT_COLUMNS =
  /\.product\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/;
const GALLERY_COLUMN = /\.gallery,\s*\.photo-empty\s*\{[^}]*grid-column:\s*1/;
const ACROSS_COLUMNS =
  /\.crumbs,\s*\.product > \.foot\s*\{[^}]*grid-column:\s*1 \/ -1/;
const IMAGE_TRANSITION = /\.card-image\s*\{[^}]*transition:\s*transform 140ms/;
const IMAGE_HOVER =
  /\.card:hover \.card-image\s*\{[^}]*transform:\s*scale\(1\.02\)/;
const IMAGE_SELECTOR = /\.card-image\s*[,{]/;
const HOVER_STILL = /\.card:hover \.card-image\s*\{[^}]*transform:\s*none/;

/** The body of the first rule whose selector is exactly `selector`, at the top level or inside `within` (a media query). */
function rule(selector: string, within?: string): string {
  const scope = within ? block(withoutComments, within) : withoutComments;
  const start = scope.search(
    new RegExp(`(?:^|\\})\\s*${escapeRegExp(selector)}\\s*\\{`)
  );
  if (start < 0) {
    return "";
  }
  const open = scope.indexOf("{", start);
  return scope.slice(open + 1, scope.indexOf("}", open));
}

/** The text inside the braces of every block whose header is exactly `header`, one after the other. */
function block(source: string, header: string): string {
  let found = "";
  let from = 0;
  for (;;) {
    const at = source.indexOf(`${header} {`, from);
    if (at < 0) {
      return found;
    }
    const open = source.indexOf("{", at);
    let depth = 0;
    let end = open;
    for (let i = open; i < source.length; i += 1) {
      if (source[i] === "{") {
        depth += 1;
      } else if (source[i] === "}") {
        depth -= 1;
      }
      if (depth === 0) {
        end = i;
        break;
      }
    }
    found += source.slice(open + 1, end);
    from = end;
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

describe("the primary button of the catalog (CFG-42)", () => {
  it("is ink on the page, from the tokens, and the hover keeps the text readable", () => {
    const body = rule(".btn-primary");
    expect(body).toContain("color: var(--primary-foreground)");
    expect(body).toContain("background: var(--primary)");
    expect(rule(".btn-primary:hover")).toContain("var(--primary)");
  });

  it("stays at the foot of the screen on a phone and in the column from 760 px", () => {
    const phone = block(css, "@media (max-width: 759.98px)");
    expect(phone).toMatch(ASK_STICKY);
    expect(phone).toMatch(ASK_BACKGROUND);
    const desktop = block(css, "@media (min-width: 760px)");
    expect(desktop).toMatch(INFO_COLUMN);
  });
});

describe("the product page in two columns from 760 px (CFG-45)", () => {
  it("has the photos on the left and the info on the right, and the crumbs and footer across", () => {
    const desktop = block(css, "@media (min-width: 760px)");
    expect(desktop).toMatch(PRODUCT_COLUMNS);
    expect(desktop).toMatch(GALLERY_COLUMN);
    expect(desktop).toMatch(ACROSS_COLUMNS);
  });

  it("lets one photo, or an odd count, fill its row of the grid", () => {
    expect(css).toContain(".gallery > :first-child:nth-last-child(odd)");
  });
});

describe("the grid of the store (CFG-47, CFG-59)", () => {
  it("has rows of 2, 3 and 4 cards, centered, so a small store is not against the left edge", () => {
    const body = rule(".grid");
    expect(body).toContain("--columns: 2");
    expect(body).toContain("display: flex");
    expect(body).toContain("flex-wrap: wrap");
    expect(body).toContain("justify-content: center");
    expect(block(css, "@media (min-width: 560px)")).toContain("--columns: 3");
    expect(block(css, "@media (min-width: 760px)")).toContain("--columns: 4");
  });

  it("makes the card fill its cell, so a row has cards of one height", () => {
    expect(rule(".grid > li")).toContain("display: flex");
    expect(rule(".grid > li")).toContain("var(--columns)");
    expect(rule(".grid .card")).toContain("flex: 1");
  });
});

describe("the photo of the card under the pointer (CFG-50)", () => {
  it("grows by two percent in 140 ms, only where there is a pointer that hovers, clipped by its box", () => {
    expect(rule(".card-media")).toContain("overflow: hidden");
    const hover = block(css, "@media (hover: hover)");
    expect(hover).toMatch(IMAGE_TRANSITION);
    expect(hover).toMatch(IMAGE_HOVER);
    // not outside the media query: a finger has no hover
    expect(withoutComments.replace(hover, "")).not.toContain("scale(1.02)");
  });

  it("stands still with prefers-reduced-motion", () => {
    const reduced = block(css, "@media (prefers-reduced-motion: reduce)");
    expect(reduced).toMatch(IMAGE_SELECTOR);
    expect(reduced).toMatch(HOVER_STILL);
  });
});

describe("the text of the store (CFG-49)", () => {
  it("has the description at 15 px, not the 13 px of the small print", () => {
    expect(rule(".store-header p")).toContain("font-size: 0.9375rem");
    expect(rule(".store-header p")).toContain("max-width: 60ch");
  });
});

describe("the footer (CFG-61)", () => {
  it("has no dot", () => {
    expect(withoutComments).not.toContain(".dot");
    expect(withoutComments).not.toContain("--mark");
  });

  it("is centered under the centered column of the store, and under the notices", () => {
    expect(rule(".notice + .foot,\n.store-header ~ .foot")).toContain(
      "justify-content: center"
    );
  });
});
