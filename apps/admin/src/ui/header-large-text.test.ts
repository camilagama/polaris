import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { PLATFORM_CAPABILITIES } from "@polaris/domain/admin/platform-capabilities";
import { createAdminPage } from "./page";

/**
 * With a very large default text the sheet rearranges the header by the shape of its markup, not by classes of its own:
 * a part that moved would leave a rule with nothing to match, and only a browser at that text size would show it. The
 * measures are of the browser; here, that the markup and the rules still meet.
 */

const sheet = readFileSync(
  new URL("../../ui/admin.css", import.meta.url),
  "utf8"
);

const BRAND =
  /<header [^>]*data-app-header="">\s*<div [^>]*>[\s\S]*<\/details>\s*<a class="[^"]*" href="\/"><svg[^>]*>(?:(?!<\/svg>)[\s\S])*<\/svg><span>Polaris<\/span><span class="[^"]*">ADMIN<\/span><\/a>\s*<div /;
// the utilities layer is what makes these rules win over the classes of the shell
const NARROW =
  /@layer utilities \{\s*@container header \(max-width: 19\.75rem\) \{([\s\S]*?\})\s*\}/;
const LONG_BUTTON = /\.hint-row button \{([^}]*)\}/;

/** The declarations of one rule of a block, without their order. */
function declarations(block: string, selector: string): string[] {
  const at = block.indexOf(`${selector} {`);
  return at < 0
    ? []
    : block
        .slice(block.indexOf("{", at) + 1, block.indexOf("}", at))
        .split(";")
        .map((line) => line.trim())
        .filter(Boolean);
}

it("rearranges the header, and only its row, brand, name and account, when the text is very large", async () => {
  const page = await createAdminPage({ css: sheet, js: "" })();
  const html = page.render({
    capabilities: PLATFORM_CAPABILITIES,
    environment: "staging",
    forbidden: false,
    id: null,
    listState: "abertos",
    screen: "inicio",
    store: null,
  });
  const narrow = NARROW.exec(sheet)?.[1] ?? "";

  expect(html).toMatch(BRAND);
  expect(declarations(narrow, "[data-app-header] > div")).toEqual(
    expect.arrayContaining(["gap: 0.25rem", "padding-inline: 0.25rem"])
  );
  expect(declarations(narrow, "[data-app-header] > div > a")).toEqual(
    expect.arrayContaining(["flex-shrink: 1", "flex-wrap: wrap"])
  );
  expect(
    declarations(narrow, "[data-app-header] > div > a > span:first-of-type")
  ).toContain("position: absolute");
  expect(declarations(narrow, "[data-app-header] > div > div")).toEqual([
    "flex-shrink: 0",
  ]);
});

it("lets the button beside a hint wrap instead of running out of the card", () => {
  expect(
    LONG_BUTTON.exec(sheet)?.[1]
      ?.split(";")
      .map((line) => line.trim())
  ).toEqual(expect.arrayContaining(["height: auto", "white-space: normal"]));
});
