import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../src", import.meta.url));

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const BADGE_START = /<Badge(?=[\s>/])/g;
const HAND_WRITTEN_WRAP = /whitespace-normal/;
const WRAP_PROP = /\swrap(?=[\s>/])/;
const CLASS_NAME_CONSTANT = /className=\{\s*([A-Za-z_$][\w$]*)\s*\}/;

/** A wrapping badge in two lines with the label corner is `<Badge wrap>`; this one is another design (an inline note). */
const OWN_DESIGN = ["sales/sale-summary-panel.tsx"];

const WRAPPING_SCREENS = {
  "catalog/product-import/import-rows-table.tsx": 4,
  "dashboard/result-cards.tsx": 1,
  "subscription/subscription-waiting.tsx": 1,
};

const BADGE_COMPONENT = "ui/badge.tsx";

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

/** The text of each `<Badge …>` opening tag, up to its closing `>` outside braces and quotes. */
function badgeTags(source: string): string[] {
  const tags: string[] = [];
  for (const start of source.matchAll(BADGE_START)) {
    let depth = 0;
    let quote = "";
    let end = start.index;
    for (; end < source.length; end += 1) {
      const char = source.charAt(end);
      if (quote) {
        quote = char === quote ? "" : quote;
      } else if (char === '"' || char === "'" || char === "`") {
        quote = char;
      } else if (char === "{") {
        depth += 1;
      } else if (char === "}") {
        depth -= 1;
      } else if (
        char === ">" &&
        depth === 0 &&
        source.charAt(end - 1) !== "="
      ) {
        break;
      }
    }
    tags.push(source.slice(start.index, end + 1));
  }
  return tags;
}

function constantWithWrap(source: string, name: string): boolean {
  const definition = new RegExp(
    `\\b${name}\\s*=\\s*["'\`][^"'\`]*whitespace-normal`
  );
  return definition.test(source);
}

function handWrittenWrap(source: string): string[] {
  return badgeTags(source).filter((tag) => {
    const constant = CLASS_NAME_CONSTANT.exec(tag)?.[1];
    return (
      HAND_WRITTEN_WRAP.test(tag) ||
      (constant !== undefined && constantWithWrap(source, constant))
    );
  });
}

const sources = walk(SRC)
  .filter((path) => TSX.test(path) && !TEST_FILE.test(path))
  .map((path) => ({
    path: relative(SRC, path),
    source: readFileSync(path, "utf8"),
  }));

describe("the badges that break into lines", () => {
  it("are written with the wrap option of Badge, not with a class of their own", () => {
    const offenders = sources
      .filter(
        ({ path }) => path !== BADGE_COMPONENT && !OWN_DESIGN.includes(path)
      )
      .filter(({ source }) => handWrittenWrap(source).length > 0)
      .map(({ path }) => path);
    expect(offenders).toEqual([]);
  });

  it("the one exception still exists and still writes its own design", () => {
    for (const path of OWN_DESIGN) {
      const found = sources.find((entry) => entry.path === path);
      expect(found, path).toBeDefined();
      expect(handWrittenWrap(found?.source ?? "")).not.toEqual([]);
    }
  });

  it("every badge of the three screens that wrap carries the wrap option", () => {
    for (const [path, count] of Object.entries(WRAPPING_SCREENS)) {
      const found = sources.find((entry) => entry.path === path);
      const tags = badgeTags(found?.source ?? "");
      expect(tags, path).toHaveLength(count);
      expect(
        tags.filter((tag) => WRAP_PROP.test(tag)),
        path
      ).toHaveLength(count);
    }
  });

  it("the guard fails on each way of writing the old recipe", () => {
    const planted = [
      '<Badge className="h-auto whitespace-normal" variant="warning">x</Badge>',
      "<Badge className={`whitespace-normal`}>x</Badge>",
      'const MARK = "h-auto whitespace-normal";\n<Badge className={MARK}>x</Badge>',
      '<Badge onClick={() => go()} className="whitespace-normal">x</Badge>',
      '<Badge\n  className="min-h-5 whitespace-normal"\n  variant="warning"\n>x</Badge>',
    ];
    for (const code of planted) {
      expect(handWrittenWrap(code), code).toHaveLength(1);
    }
    expect(handWrittenWrap("<Badge wrap>x</Badge>")).toEqual([]);
    expect(handWrittenWrap('<Badge variant="warning" wrap>x</Badge>')).toEqual(
      []
    );
  });

  it("the wrap check does not take flex-wrap for the option", () => {
    expect(WRAP_PROP.test('<Badge className="flex-wrap">x</Badge>')).toBe(
      false
    );
    expect(WRAP_PROP.test("<Badge wrap>x</Badge>")).toBe(true);
  });
});
