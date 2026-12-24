import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { plant } from "./gate-exit-test-helpers.mjs";
import { trackTree } from "./track-tree.mjs";
import {
  checkRepository,
  installsFixedClock,
} from "./verify-e2e-fixed-dates.mjs";

describe("what does not fix the clock", () => {
  it.each([
    "await page.clock.resume();",
    "const label = setFixedTimeLabel(row);",
    "await page.clock.install({ timezoneId: zone }); await wait(time);",
    "vi.useFakeTimers({ toFake: knownTimers });",
    "vi.useFakeTimers();\nconst now = read();",
  ])("%s", (source) => {
    expect(installsFixedClock(source)).toBe(false);
  });
});

describe("which apps are read", () => {
  it("counts the Playwright code of an app other than the web one", () => {
    const base = mkdtempSync(path.join(tmpdir(), "e2e-fixed-dates-gaps-"));
    try {
      plant(base, "apps/admin/e2e/a.e2e.ts", 'const when = "2026-01-01";\n');
      trackTree(base);
      expect(
        checkRepository(base, {}).map((problem) => problem.split(":")[0])
      ).toEqual(["apps/admin/e2e/a.e2e.ts"]);
    } finally {
      rmSync(base, { force: true, recursive: true });
    }
  });
});
