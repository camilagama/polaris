import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { plant, plantListedTree, runOn } from "./gate-exit-test-helpers.mjs";
import { trackTree } from "./track-tree.mjs";
import { GATE_ROLLBACK_LIST } from "./verify-gate-rollback.list.mjs";

const SCRIPT = fileURLToPath(
  new URL("./verify-gate-rollback.mjs", import.meta.url)
);
const BARE = 'await query("ROLLBACK");\n';
const EXTRA = "apps/web/scripts/extra-gate.ts";
// one Node child and two git calls per test; a loaded runner can pass the default 5 s
const CHILD_PROCESS_TIMEOUT_MS = 30_000;

describe("the exit code of verify-gate-rollback", () => {
  it(
    "exits 0 and says so when the tree matches the list",
    () => {
      const base = mkdtempSync(path.join(tmpdir(), "gate-rollback-exit-"));
      try {
        plantListedTree(base, GATE_ROLLBACK_LIST, BARE);
        trackTree(base);
        const clean = runOn(SCRIPT, base);

        expect(clean.status).toBe(0);
        expect(clean.stderr).toBe("");
        expect(clean.stdout).toContain(
          "Nenhum ROLLBACK solto novo em gate de banco."
        );
      } finally {
        rmSync(base, { force: true, recursive: true });
      }
    },
    CHILD_PROCESS_TIMEOUT_MS
  );

  it(
    "exits 1 naming the file and the count when a gate sends a bare ROLLBACK without being on the list",
    () => {
      const base = mkdtempSync(path.join(tmpdir(), "gate-rollback-exit-"));
      try {
        plantListedTree(base, GATE_ROLLBACK_LIST, BARE);
        plant(base, EXTRA, BARE);
        trackTree(base);
        const dirty = runOn(SCRIPT, base);

        expect(dirty.status).toBe(1);
        expect(dirty.stderr).toContain(`${EXTRA} (linha 1): 1`);
        expect(dirty.stderr).toContain(
          "1 problema(s) de ROLLBACK solto em gate de banco."
        );
        expect(dirty.stdout).not.toContain("Nenhum ROLLBACK solto");
      } finally {
        rmSync(base, { force: true, recursive: true });
      }
    },
    CHILD_PROCESS_TIMEOUT_MS
  );
});
