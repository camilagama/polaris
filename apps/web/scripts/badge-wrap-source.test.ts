import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const BADGE_OPEN = /<Badge\b[^>]*>/g;
const WRAP_PROP = /<Badge\b[^>]*\bwrap\b/;
const BADGE_CLASS_NAME = /className=(?:"([^"]*)"|\{([^}]*)\})/;
const HAND_WRITTEN_WRAP = /whitespace-normal/;

const WRAPPING_SCREENS = [
  "../src/catalog/product-import/import-rows-table.tsx",
  "../src/dashboard/result-cards.tsx",
  "../src/subscription/subscription-waiting.tsx",
];

function badgesWithHandWrittenWrap(source: string) {
  return (source.match(BADGE_OPEN) ?? []).filter((tag) => {
    const className = BADGE_CLASS_NAME.exec(tag);
    return HAND_WRITTEN_WRAP.test(className?.[1] ?? className?.[2] ?? "");
  });
}

describe("the badges that break into lines", () => {
  it("use the wrap option of Badge, not a class written by hand", () => {
    for (const file of WRAPPING_SCREENS) {
      const source = readFileSync(
        fileURLToPath(new URL(file, import.meta.url)),
        "utf8"
      );
      expect(source, file).toMatch(WRAP_PROP);
      expect(badgesWithHandWrittenWrap(source), file).toEqual([]);
    }
  });

  it("the guard fails on a Badge that writes whitespace-normal by hand", () => {
    expect(
      badgesWithHandWrittenWrap(
        '<Badge className="h-auto whitespace-normal" variant="warning">x</Badge>'
      )
    ).toHaveLength(1);
    expect(
      badgesWithHandWrittenWrap(
        "<Badge className={`whitespace-normal`}>x</Badge>"
      )
    ).toHaveLength(1);
    expect(badgesWithHandWrittenWrap("<Badge wrap>x</Badge>")).toEqual([]);
  });
});
