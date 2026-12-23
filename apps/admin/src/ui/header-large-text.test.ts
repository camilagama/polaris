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
  /<header [^>]*data-app-header="">\s*<div [^>]*>[\s\S]*<a class="[^"]*" href="\/"><svg[^>]*>(?:(?!<\/svg>)[\s\S])*<\/svg><span>Polaris<\/span><span class="[^"]*">ADMIN<\/span><\/a>\s*<div /;
const NARROW = /@container header \(max-width: 19\.75rem\) \{([\s\S]*?\})\s*\}/;
const WRAPS = /\[data-app-header\] > div > a \{[^}]*flex-wrap: wrap;/;
const HIDES_NAME =
  /\[data-app-header\] > div > a > span:first-of-type \{[^}]*position: absolute;/;
const KEEPS_ACCOUNT = /\[data-app-header\] > div > div \{[^}]*flex-shrink: 0;/;

it("leaves the name of the header's brand, and only it, to the screen reader when the text is very large", async () => {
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
  expect(narrow).toMatch(WRAPS);
  expect(narrow).toMatch(HIDES_NAME);
  expect(narrow).toMatch(KEEPS_ACCOUNT);
});
