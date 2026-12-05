import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { plant, plantListedTree, runOn } from "./gate-exit-test-helpers.mjs";
import { trackTree } from "./track-tree.mjs";
import { E2E_FIXED_DATES_LIST } from "./verify-e2e-fixed-dates.list.mjs";

const SCRIPT = fileURLToPath(
  new URL("./verify-e2e-fixed-dates.mjs", import.meta.url)
);
const DATE_LINE = 'const when = "2026-01-01";\n';
// two Node children and four git calls per test; a loaded runner can pass the default 5 s
const CHILD_PROCESS_TIMEOUT_MS = 30_000;
const EXTRA = "apps/web/e2e/extra.e2e.ts";

describe("the exit code of verify-e2e-fixed-dates", () => {
  it(
    "exits 0 and says so when the tree matches the list, and exits 1 naming the file when one date is added",
    () => {
      const base = mkdtempSync(path.join(tmpdir(), "e2e-fixed-dates-exit-"));
      try {
        plantListedTree(base, E2E_FIXED_DATES_LIST, DATE_LINE);
        trackTree(base);
        const clean = runOn(SCRIPT, base);
        expect(clean.status).toBe(0);
        expect(clean.stderr).toBe("");
        expect(clean.stdout).toContain(
          "Nenhuma data fixa nova em teste de navegador sem relógio fixo."
        );

        plant(base, EXTRA, DATE_LINE);
        trackTree(base);
        const dirty = runOn(SCRIPT, base);
        expect(dirty.status).toBe(1);
        expect(dirty.stderr).toContain(
          `${EXTRA}: 1 data(s) ISO fixa(s) em teste de navegador sem relógio fixo.`
        );
        expect(dirty.stderr).toContain(
          "1 problema(s) de data fixa sem relógio fixo em teste de navegador."
        );
        expect(dirty.stdout).not.toContain("Nenhuma data fixa");
      } finally {
        rmSync(base, { force: true, recursive: true });
      }
    },
    CHILD_PROCESS_TIMEOUT_MS
  );
});
