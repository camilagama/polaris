import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { plant, runOn } from "./gate-exit-test-helpers.mjs";
import { trackTree } from "./track-tree.mjs";

const SCRIPT = fileURLToPath(
  new URL("./verify-doc-paths.mjs", import.meta.url)
);
// one Node child plus git init, add and ls-files per case; a loaded runner can pass the default 5 s
const CHILD_PROCESS_TIMEOUT_MS = 30_000;

describe("the exit code of verify-doc-paths", () => {
  it(
    "exits 0 and says so when every path a document names is in the repository",
    () => {
      const base = mkdtempSync(path.join(tmpdir(), "doc-paths-exit-"));
      try {
        plant(base, "docs/guide.md", "See `docs/other.md` for the rest.\n");
        plant(base, "docs/other.md", "The other document.\n");
        trackTree(base);
        const clean = runOn(SCRIPT, base);

        expect(clean.status).toBe(0);
        expect(clean.stderr).toBe("");
        expect(clean.stdout).toContain(
          "Todo caminho citado nos documentos está versionado"
        );
      } finally {
        rmSync(base, { force: true, recursive: true });
      }
    },
    CHILD_PROCESS_TIMEOUT_MS
  );

  it(
    "exits 1 naming the document and the path when a document names one that is not there",
    () => {
      const base = mkdtempSync(path.join(tmpdir(), "doc-paths-exit-"));
      try {
        plant(base, "docs/guide.md", "See `docs/missing.md` for the rest.\n");
        trackTree(base);
        const dirty = runOn(SCRIPT, base);

        expect(dirty.status).toBe(1);
        expect(dirty.stderr).toContain(
          "docs/guide.md → docs/missing.md: 1 referência(s) a um caminho que não existe no repositório."
        );
        expect(dirty.stderr).toContain(
          "1 problema(s) de caminho nos documentos."
        );
        expect(dirty.stdout).not.toContain("Todo caminho citado");
      } finally {
        rmSync(base, { force: true, recursive: true });
      }
    },
    CHILD_PROCESS_TIMEOUT_MS
  );
});
