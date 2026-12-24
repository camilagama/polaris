import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  compare,
  jobBlock,
  WORKERD_FILE,
  workflowProblems,
} from "./ci-unit-coverage.mjs";

const SCRIPT = fileURLToPath(
  new URL("./ci-unit-coverage.mjs", import.meta.url)
);
const STEP_SPLIT = /\n(?= {6}- )/;
const workflow = readFileSync(
  fileURLToPath(new URL("../.github/workflows/ci.yml", import.meta.url)),
  "utf8"
);

/** The text with `from` replaced once; a plant that matches nothing would test nothing, so it throws. */
function plant(text, from, to) {
  if (!text.includes(from)) {
    throw new Error(`plant did not match: ${from}`);
  }
  return text.replace(from, () => to);
}

const staticChecks = jobBlock(workflow, "static-checks");

function step(name) {
  const found = staticChecks
    .split(STEP_SPLIT)
    .find((text) => text.includes(`name: ${name}\n`));
  if (found === undefined) {
    throw new Error(`ci.yml: static-checks has no step named ${name}`);
  }
  return found;
}

const withStaticChecks = (changed) => plant(workflow, staticChecks, changed);

describe("a linha de comando da guarda dos testes unitários", () => {
  it("sai com 1 quando nenhum shard entregou relatório", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ci-unit-coverage-cli-"));
    try {
      const list = path.join(dir, "list.json");
      writeFileSync(
        list,
        JSON.stringify([{ file: path.join(dir, WORKERD_FILE) }])
      );
      const result = spawnSync(
        process.execPath,
        [
          SCRIPT,
          "--list",
          list,
          "--reports",
          path.join(dir, "reports"),
          "--shards",
          "1",
          "--root",
          dir,
        ],
        { encoding: "utf8" }
      );
      expect(result.stdout).toContain("relatório do shard 1 ausente");
      expect(result.status).toBe(1);
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
});

describe("um arquivo que a lista tem em dois projetos", () => {
  const twice = "packages/domain/src/dois.test.ts";
  const run = (...names) =>
    compare({
      list: [WORKERD_FILE, twice, twice].map((file) => ({ file })),
      reports: new Map([
        [
          1,
          {
            testResults: [WORKERD_FILE, ...names].map((name) => ({
              assertionResults: [{ status: "passed" }],
              name,
            })),
          },
        ],
      ]),
      root: "/repo",
      shards: 1,
    });

  it("passa rodado duas vezes", () => {
    expect(run(twice, twice).problems).toEqual([]);
  });

  it("falta quando rodou uma vez só", () => {
    expect(run(twice).problems).toEqual([
      `arquivo da lista que nenhum shard rodou: ${twice}`,
    ]);
  });
});

describe("a forma do ci.yml que a guarda não pode aceitar", () => {
  it("a conferência do pacote comentada não vale", () => {
    const built = step("Tests that read the build");
    const check = built
      .split("\n")
      .find((line) => line.includes("find apps/web/dist"));
    const commented = plant(built, check, check.replace("if ", "# if "));
    expect(
      workflowProblems(withStaticChecks(plant(staticChecks, built, commented)))
    ).toEqual([
      "os testes que leem o build não conferem o pacote de apps/web/dist antes do vitest",
    ]);
  });

  it("os testes que leem o build antes do Build não valem", () => {
    const built = step("Tests that read the build");
    const build = step("Build");
    const moved = plant(
      plant(staticChecks, `\n${built}`, ""),
      build,
      `${built}\n${build}`
    );
    expect(workflowProblems(withStaticChecks(moved))).toEqual([
      "o static-checks não roda os testes que leem o build depois do Build",
    ]);
  });

  it("continue-on-error por expressão também não vale", () => {
    const unit = jobBlock(workflow, "unit-tests");
    const expression = ["$", "{{ matrix.shard == 1 }}"].join("");
    const lenient = plant(
      unit,
      "    runs-on:",
      `    continue-on-error: ${expression}\n    runs-on:`
    );
    expect(workflowProblems(plant(workflow, unit, lenient))).toEqual([
      "o job unit-tests tem continue-on-error",
    ]);
  });
});
