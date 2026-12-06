import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { plant, plantListedTree, runOn } from "./gate-exit-test-helpers.mjs";
import { trackTree } from "./track-tree.mjs";
import { TEST_CLOCK_LIST } from "./verify-test-clock.list.mjs";

const SCRIPT = fileURLToPath(
  new URL("./verify-test-clock.mjs", import.meta.url)
);
const READ = "const now = Date.now();\n";
const EXTRA = "apps/web/src/extra-clock.test.ts";
// one Node child plus git init, add and ls-files per case; a loaded runner can pass the default 5 s
const CHILD_PROCESS_TIMEOUT_MS = 30_000;

describe("the exit code of verify-test-clock", () => {
  it(
    "exits 0 and says so when the tree matches the list",
    () => {
      const base = mkdtempSync(path.join(tmpdir(), "test-clock-exit-"));
      try {
        plantListedTree(base, TEST_CLOCK_LIST, READ);
        trackTree(base);
        const clean = runOn(SCRIPT, base);

        expect(clean.status).toBe(0);
        expect(clean.stderr).toBe("");
        expect(clean.stdout).toContain(
          "Nenhuma leitura nova do relógio real nos testes."
        );
      } finally {
        rmSync(base, { force: true, recursive: true });
      }
    },
    CHILD_PROCESS_TIMEOUT_MS
  );

  it(
    "exits 1 naming the file and the count when one test reads the clock without being on the list",
    () => {
      const base = mkdtempSync(path.join(tmpdir(), "test-clock-exit-"));
      try {
        plantListedTree(base, TEST_CLOCK_LIST, READ);
        plant(base, EXTRA, READ);
        trackTree(base);
        const dirty = runOn(SCRIPT, base);

        expect(dirty.status).toBe(1);
        expect(dirty.stderr).toContain(
          `${EXTRA}: 1 leitura(s) do relógio real`
        );
        expect(dirty.stderr).toContain(
          "1 problema(s) de relógio solto em teste."
        );
        expect(dirty.stdout).not.toContain("Nenhuma leitura nova");
      } finally {
        rmSync(base, { force: true, recursive: true });
      }
    },
    CHILD_PROCESS_TIMEOUT_MS
  );
});
