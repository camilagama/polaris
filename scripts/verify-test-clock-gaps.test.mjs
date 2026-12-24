import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { plant } from "./gate-exit-test-helpers.mjs";
import { trackTree } from "./track-tree.mjs";
import { checkRepository, countTestClock } from "./verify-test-clock.mjs";

describe("which test files are read", () => {
  it("reads a `.test.js` file and a test at the root of the repository", () => {
    const base = mkdtempSync(path.join(tmpdir(), "test-clock-gaps-"));
    try {
      const read = "export const at = Date.now();\n";
      plant(base, "apps/web/src/a.test.js", read);
      plant(base, "root.test.ts", read);
      trackTree(base);
      expect(
        checkRepository(base, {}).map((problem) => problem.split(":")[0])
      ).toEqual(["apps/web/src/a.test.js", "root.test.ts"]);
    } finally {
      rmSync(base, { force: true, recursive: true });
    }
  });
});

describe("Date as the expected type of a matcher", () => {
  it("does not excuse a read of the clock passed to something that only looks like one", () => {
    expect(countTestClock("z.any(Date.now());\ncompany(Date.now());\n")).toBe(
      2
    );
  });
});
