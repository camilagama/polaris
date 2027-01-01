import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Two things only a browser shows at work, held here rule by rule: the contour of the secondary button on a grey block
 * in the dark theme, and the link of each failure in the list of falhas de envio, which takes two lines at most without
 * pushing the table out of its card.
 */

const sheet = readFileSync(
  new URL("../../ui/admin.css", import.meta.url),
  "utf8"
).replace(/\s+/g, " ");

const LIGHT_CONTOUR =
  ".area .area button.secondary { border-color: var(--border);";
const DARK_CONTOUR =
  "@media (prefers-color-scheme: dark) { .area .area button.secondary { border-color: var(--input); } }";

const COMMENTS = /\/\*.*?\*\//g;
const INNERMOST_RULE = /([^{}]+)\{([^{}]*)\}/g;
const NEGATION = /:not\([^)]*\)/g;
const SECONDARY = /\.secondary(?![\w-])/;
const COLOURS_A_BORDER =
  /(?:^|;)\s*border(?![a-z-]*(?:radius|width|style|spacing|collapse))[a-z-]*\s*:/;

/** The selector of every rule that reaches a secondary button and can colour its border, however it is written. */
const contourSelectors = (css: string) =>
  [...css.replace(COMMENTS, "").matchAll(INNERMOST_RULE)]
    .filter(
      ([, selector = "", body = ""]) =>
        SECONDARY.test(selector.replace(NEGATION, "")) &&
        COLOURS_A_BORDER.test(body)
    )
    .map(([, selector = ""]) => selector.trim());

const cells = (condition: string, padding: string) =>
  `@container ${condition} { .grid.incident-list th, .grid.incident-list td { padding-inline: ${padding}; } }`;

describe("the contour of the secondary button on a grey block", () => {
  it("is the field's border in the dark theme, over the light one", () => {
    expect(sheet).toContain(DARK_CONTOUR);
    expect(sheet.indexOf(DARK_CONTOUR)).toBeGreaterThan(
      sheet.indexOf(LIGHT_CONTOUR)
    );
    expect(sheet).toContain(LIGHT_CONTOUR);
  });

  it("has one design: no other rule colours the border of a secondary button", () => {
    expect(contourSelectors(sheet)).toEqual([
      ".area .area button.secondary",
      ".area .area button.secondary",
    ]);
  });

  it.each([
    ".area .area .secondary { border-color: red; }",
    "button.secondary { border: 1px solid red; }",
    "button:is(.secondary) { border-top-color: red; }",
    ".grid .secondary:hover { border-inline-color: red; }",
    "@media (prefers-color-scheme: dark) { a.secondary { border-bottom: 1px solid red; } }",
  ])("would see a second design written as %s", (planted) => {
    expect(contourSelectors(`${sheet} ${planted}`)).toHaveLength(3);
  });

  it.each([
    "button:not(.secondary, .ghost) { border-color: red; }",
    "button.secondary { border-radius: 0; border-width: 1px; }",
    ".secondary-note { border-color: red; }",
  ])("does not count %s", (planted) => {
    expect(contourSelectors(`${sheet} ${planted}`)).toHaveLength(2);
  });
});

describe("the link of each failure in the list of falhas de envio", () => {
  it("has a floor that keeps it in two lines", () => {
    expect(sheet).toContain(
      ".grid.incident-list a { display: inline-block; min-width: 7.5ch; }"
    );
  });

  it("is paid for by the side padding of the cells, so the table stays in the card", () => {
    const eight = cells("(width > 51rem) and (width < 55rem)", "0.5rem");
    const six = cells("(width > 51rem) and (width < 53rem)", "0.375rem");

    expect(sheet).toContain(six);
    // the two tie in specificity, so the narrower padding wins only by coming later
    expect(sheet.indexOf(six)).toBeGreaterThan(sheet.indexOf(eight));
    expect(sheet).toContain(
      cells("(width >= 55rem) and (width < 57rem)", "0.5rem")
    );
  });
});
