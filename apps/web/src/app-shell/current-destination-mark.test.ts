import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(
  fileURLToPath(new URL("./app-shell.tsx", import.meta.url)),
  "utf8"
);
const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm, "");

const BRAND_RED = /\b(?:bg|text|border|fill|stroke)-mark\b/;
const CURRENT_TAB = /const CURRENT_TAB = "([^"]*)"/;
const IDLE_TAB = /const IDLE_TAB = "([^"]*)"/;

describe("the current destination in the shell", () => {
  it("is never told by the brand red, which is also the red of an error", () => {
    expect(CODE).not.toMatch(BRAND_RED);
  });

  it("is told on the bottom bar by the ink and the weight of the icon and the label", () => {
    expect(CODE.match(CURRENT_TAB)?.[1]).toBe("font-medium text-foreground");
    expect(CODE.match(IDLE_TAB)?.[1]).toBe("font-normal text-muted-foreground");
  });
});
