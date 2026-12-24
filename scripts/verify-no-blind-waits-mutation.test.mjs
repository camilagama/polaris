import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { countBlindWaits, isPlaywrightFile } from "./verify-no-blind-waits.mjs";

const SCRIPT = fileURLToPath(
  new URL("./verify-no-blind-waits.mjs", import.meta.url)
);
// the child reads the whole tree; a loaded runner can pass the default 5 s
const REPOSITORY_WALK_TIMEOUT_MS = 30_000;

describe("every blind wait of a file counts", () => {
  it.each([
    [
      "two promises resolved through a function",
      "await new Promise(function (r) { setTimeout(r, 1); });\n".repeat(2),
    ],
    [
      "an import and a require of the timers module",
      [
        'import { setTimeout as a } from "node:timers/promises";',
        'const b = require("node:timers/promises");',
      ].join("\n"),
    ],
  ])("%s", (_, source) => {
    expect(countBlindWaits(source)).toBe(2);
  });

  it.each([
    "await new Promise((r) => window.setTimeout(r, 10));",
    "await new Promise((r) => self.setTimeout(r, 10));",
    "await new Promise(function (r) { window.setTimeout(r, 10); });",
    "await new Promise(function (r) { self.setTimeout(r, 10); });",
    "await new Promise<void>(function (r) { setTimeout(r, 10); });",
  ])("counts %s", (source) => {
    expect(countBlindWaits(source)).toBe(1);
  });
});

describe("Playwright code in every extension", () => {
  it.each([
    "apps/web/e2e/helper.mjs",
    "apps/web/e2e/helper.js",
    "apps/web/e2e/helper.tsx",
    "apps/web/src/a.e2e.tsx",
    "apps/web/src/a.e2e.mjs",
    "apps/web/src/a.e2e.js",
  ])("%s", (file) => {
    expect(isPlaywrightFile(file)).toBe(true);
  });

  it("is told by the folder, not by a file name that starts with e2e", () => {
    expect(isPlaywrightFile("scripts/e2e-flaky-report.mjs")).toBe(false);
  });
});

describe("the command of the check", () => {
  it(
    "reads this repository when no folder is given",
    () => {
      const child = spawnSync(process.execPath, [SCRIPT], {
        encoding: "utf8",
      });

      expect(child.stderr).toBe("");
      expect(child.stdout).toContain(
        "Nenhuma espera por tempo fixo nova nos testes de navegador."
      );
      expect(child.status).toBe(0);
    },
    REPOSITORY_WALK_TIMEOUT_MS
  );
});
