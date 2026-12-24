import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { plant, runOn } from "./gate-exit-test-helpers.mjs";
import { VITEST_SHUFFLE_LIST } from "./verify-vitest-shuffle.list.mjs";
import { shuffleProblems } from "./verify-vitest-shuffle.mjs";

const SCRIPT = fileURLToPath(
  new URL("./verify-vitest-shuffle.mjs", import.meta.url)
);
// one Node child per case; a loaded runner can pass the default 5 s
const CHILD_PROCESS_TIMEOUT_MS = 30_000;
const FILE = "a/vitest.config.ts";
const LIST = { [FILE]: { needs: ["files", "tests"], reason: "r" } };
const ORDERED = "sequence: { shuffle: { files: true, tests: true } }";
const EXPRESSION = "${";

const problemsFor = (body) =>
  shuffleProblems(
    { [FILE]: `export default defineConfig({ test: { ${body} } });\n` },
    LIST
  );

describe("template literals in a config", () => {
  it("does not read a `sequence` written in a template nested inside another", () => {
    const name = `name: \`a ${EXPRESSION}b ? \`${ORDERED}\` : ""}\``;
    expect(problemsFor(name)).toHaveLength(1);
  });
});

describe("a config with more than one `projects` array", () => {
  it("asks every project of every array for its own order", () => {
    const ordered = `{ test: { ${ORDERED} } }`;
    const body = `${ORDERED}, ...(ci ? { projects: [${ordered}] } : { projects: [{ test: { name: "x" } }] })`;
    const problems = problemsFor(body);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("projeto inline 2");
  });
});

describe("the exit code of verify-vitest-shuffle", () => {
  const run = (broken) => {
    const base = mkdtempSync(path.join(tmpdir(), "vitest-shuffle-exit-"));
    try {
      for (const file of Object.keys(VITEST_SHUFFLE_LIST)) {
        const sequence = file === broken ? "name: 'x'" : ORDERED;
        plant(base, file, `export default { test: { ${sequence} } };\n`);
      }
      return runOn(SCRIPT, base);
    } finally {
      rmSync(base, { force: true, recursive: true });
    }
  };

  it(
    "exits 0 and says so when every config of the list keeps the random order",
    () => {
      const clean = run(null);
      expect(clean.status).toBe(0);
      expect(clean.stderr).toBe("");
      expect(clean.stdout).toContain("Ordem aleatória do Vitest ligada");
    },
    CHILD_PROCESS_TIMEOUT_MS
  );

  it(
    "exits 1 naming the config when a single one drops the random order",
    () => {
      const [broken] = Object.keys(VITEST_SHUFFLE_LIST);
      const dirty = run(broken);
      expect(dirty.status).toBe(1);
      expect(dirty.stderr).toContain(`${broken}: falta`);
      expect(dirty.stderr).toContain(
        "1 config(s) sem ordem aleatória do Vitest."
      );
      expect(dirty.stdout).not.toContain("Ordem aleatória do Vitest ligada");
    },
    CHILD_PROCESS_TIMEOUT_MS
  );
});
