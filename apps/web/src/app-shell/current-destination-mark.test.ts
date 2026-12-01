import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SOURCE = readFileSync(
  fileURLToPath(new URL("./app-shell.tsx", import.meta.url)),
  "utf8"
);

const COMMENT = /\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;
const BRAND_RED = /-mark\b|--mark\b/;
const CURRENT_TAB = /const CURRENT_TAB = "([^"]*)"/;
const IDLE_TAB = /const IDLE_TAB = "([^"]*)"/;

/** True when the source paints with the brand red by any utility (`bg-mark`, `ring-mark`, `from-mark`) or by the variable. */
function usesBrandRed(source: string): boolean {
  return BRAND_RED.test(source.replace(COMMENT, ""));
}

describe("the current destination in the shell", () => {
  it("is never told by the brand red, which is also the red of an error", () => {
    expect(usesBrandRed(SOURCE)).toBe(false);
  });

  it.each([
    'className="absolute top-0 h-0.5 bg-mark"',
    'className="ring-2 ring-mark"',
    'className="outline-mark"',
    'className="from-mark to-transparent"',
    'style={{ color: "var(--mark)" }}',
  ])("rejects a planted use of the brand red: %s", (planted) => {
    expect(usesBrandRed(`const x = <i ${planted} />;`)).toBe(true);
  });

  it("does not take a comment that names the red for a use of it", () => {
    expect(
      usesBrandRed("/* never bg-mark */ const x = 1; // not ring-mark")
    ).toBe(false);
  });

  it("is told on the bottom bar by the ink and the weight of the icon and the label", () => {
    expect(SOURCE.match(CURRENT_TAB)?.[1]).toBe("font-medium text-foreground");
    expect(SOURCE.match(IDLE_TAB)?.[1]).toBe(
      "font-normal text-muted-foreground"
    );
  });
});
