import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The failures that reading again does not fix (a refusal, a case that is not there, a session that ended) are listed
 * in `api.ts` under this name and no screen declares a list of its own with it: a second list drifts, and a button of
 * "Reler" then shows where reading cannot help.
 */

const PAGE = fileURLToPath(new URL("../../ui/", import.meta.url));
const TS_SOURCE = /\.ts$/;
const TEST_FILE = /\.test\.ts$/;
const DEFINITION = /(?:const|let|var)\s+NOT_FIXED_BY_READING\b/;
const PLANTED_COPY = "const NOT_FIXED_BY_READING = new Set(['forbidden']);";

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(path);
    }
    return TS_SOURCE.test(entry.name) && !TEST_FILE.test(entry.name)
      ? [path]
      : [];
  });
}

describe("NOT_FIXED_BY_READING", () => {
  it("is defined in api.ts only", () => {
    const defining = sourceFiles(PAGE)
      .filter((file) => DEFINITION.test(readFileSync(file, "utf8")))
      .map((file) => file.slice(PAGE.length));

    expect(defining).toEqual(["api.ts"]);
  });

  it("is told apart from a use of the list by the check above", () => {
    expect(DEFINITION.test(PLANTED_COPY)).toBe(true);
    expect(DEFINITION.test("if (NOT_FIXED_BY_READING.has(problem)) {")).toBe(
      false
    );
    expect(
      DEFINITION.test('import { NOT_FIXED_BY_READING } from "./api";')
    ).toBe(false);
  });
});
