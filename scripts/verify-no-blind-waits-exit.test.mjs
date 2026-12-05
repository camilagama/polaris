import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { plant, plantListedTree, runOn } from "./gate-exit-test-helpers.mjs";
import { trackTree } from "./track-tree.mjs";
import { BLIND_WAITS_LIST } from "./verify-no-blind-waits.list.mjs";

const SCRIPT = fileURLToPath(
  new URL("./verify-no-blind-waits.mjs", import.meta.url)
);
const SLEEP = "await page.waitForTimeout(1);\n";
// two Node children and four git calls per test; a loaded runner can pass the default 5 s
const CHILD_PROCESS_TIMEOUT_MS = 30_000;
const EXTRA = "apps/web/e2e/extra.e2e.ts";

describe("the exit code of verify-no-blind-waits", () => {
  it(
    "exits 0 and says so when the tree matches the list, and exits 1 naming the file when one wait is added",
    () => {
      const base = mkdtempSync(path.join(tmpdir(), "blind-waits-exit-"));
      try {
        plantListedTree(base, BLIND_WAITS_LIST, SLEEP);
        trackTree(base);
        const clean = runOn(SCRIPT, base);
        expect(clean.status).toBe(0);
        expect(clean.stderr).toBe("");
        expect(clean.stdout).toContain(
          "Nenhuma espera por tempo fixo nova nos testes de navegador."
        );

        plant(base, EXTRA, SLEEP);
        trackTree(base);
        const dirty = runOn(SCRIPT, base);
        expect(dirty.status).toBe(1);
        expect(dirty.stderr).toContain(`${EXTRA}: 1 espera(s) por tempo fixo.`);
        expect(dirty.stderr).toContain(
          "1 problema(s) de espera por tempo fixo."
        );
        expect(dirty.stdout).not.toContain("Nenhuma espera");
      } finally {
        rmSync(base, { force: true, recursive: true });
      }
    },
    CHILD_PROCESS_TIMEOUT_MS
  );
});
