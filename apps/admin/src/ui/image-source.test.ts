import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The Admin page shows an image only of bytes it already holds: a URL of bytes is made in one place, `dom.objectUrl`,
 * which registers it, and no other source writes a `src` by name (`dom.el` takes a `src` only on an `img` and only of
 * a registered URL, `ui/dom.test.ts`).
 */

const ui = fileURLToPath(new URL("../../ui", import.meta.url));
const OBJECT_URL_MADE = /createObjectURL/g;
const SRC_SET = /setAttribute(NS)?\(\s*(null\s*,\s*)?["'`]src/i;
const TEST_FILE = /\.test\.ts$/;
/** The fakes the tests of the page share, by exact name: any other file is page code. */
const TEST_SUPPORT = ["test-dom.ts", "test-imaging.ts", "test-page.ts"];

const isPageSource = (file: string) =>
  file.endsWith(".ts") && !TEST_FILE.test(file) && !TEST_SUPPORT.includes(file);

function pageSources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return pageSources(path);
    }
    return isPageSource(relative(ui, path)) ? [path] : [];
  });
}

const sources = pageSources(ui).map((path) => ({
  code: readFileSync(path, "utf8"),
  file: relative(ui, path),
}));

const makersIn = (list: typeof sources) =>
  list.flatMap(({ code, file }) =>
    (code.match(OBJECT_URL_MADE) ?? []).map(() => file)
  );

describe("where a source of the Admin page comes from", () => {
  it("reads the page's sources (the scan is not vacuous)", () => {
    expect(sources.length).toBeGreaterThan(20);
    expect(sources.map(({ file }) => file)).toContain("views/entry-art.ts");
  });

  it("leaves out only the named fakes, which exist", () => {
    expect(
      readdirSync(ui)
        .filter((file) => file.startsWith("test-"))
        .sort()
    ).toEqual(TEST_SUPPORT);
    for (const planted of ["test-other.ts", "views/test-dom.ts"]) {
      expect(isPageSource(planted)).toBe(true);
    }
  });

  it("makes a URL of bytes in dom.ts alone, once", () => {
    expect(makersIn(sources)).toEqual(["dom.ts"]);
  });

  it("never writes a src by name", () => {
    expect(
      sources.filter(({ code }) => SRC_SET.test(code)).map(({ file }) => file)
    ).toEqual([]);
  });

  it("sees each of the two when it is there (control)", () => {
    expect(
      makersIn([{ code: "URL.createObjectURL(x)", file: "views/other.ts" }])
    ).toEqual(["views/other.ts"]);
    for (const planted of [
      'image.setAttribute("src", url)',
      "image.setAttribute( 'SRC', url)",
      'image.setAttributeNS(null, "src", url)',
    ]) {
      expect(planted).toMatch(SRC_SET);
    }
  });
});
