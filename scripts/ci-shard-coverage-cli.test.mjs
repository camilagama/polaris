import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(
  new URL("./ci-shard-coverage.mjs", import.meta.url)
);

const report = (name, results = []) => ({
  suites: [{ file: name, specs: [{ tests: [{ projectName: "p", results }] }] }],
});

describe("a linha de comando da guarda de cobertura", () => {
  let dir;

  const write = (name, value) => {
    const target = path.join(dir, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(value));
    return target;
  };

  /** Two suites, one file each; `planned` says which suites the only shard has and ran. */
  const run = (planned, extra = []) => {
    const names = { "offline-poc": "a.e2e.ts", pwa: "c.e2e.ts" };
    const files = {};
    for (const suite of planned) {
      files[suite] = [names[suite]];
      write(
        `reports/playwright-timings-shard-1/timings-${suite}.json`,
        report(names[suite], [{ status: "passed" }])
      );
    }
    files.pwa = [...(files.pwa ?? []), ...extra];
    const lists = Object.entries(names).flatMap(([suite, name]) => [
      "--list",
      `${suite}=${write(`${suite}.json`, report(name))}`,
    ]);
    return spawnSync(
      process.execPath,
      [
        SCRIPT,
        "--plan",
        write("plan.json", { shards: [{ files, shard: 1 }] }),
        ...lists,
        "--reports",
        path.join(dir, "reports"),
      ],
      { encoding: "utf8" }
    );
  };

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "shard-coverage-lists-"));
  });

  afterEach(() => {
    rmSync(dir, { force: true, recursive: true });
  });

  it("passa com as duas suítes planejadas e rodadas", () => {
    const result = run(["offline-poc", "pwa"]);
    expect(result.status, result.stderr).toBe(0);
  });

  it("confere todas as --list, não só a última", () => {
    const result = run(["pwa"]);
    expect(result.stderr).toContain(
      "fora do plano: offline-poc a.e2e.ts está no --list e em nenhum shard"
    );
    expect(result.status).toBe(1);
  });

  it("sai com 1 quando há uma diferença só", () => {
    const result = run(["offline-poc", "pwa"], ["apagado.e2e.ts"]);
    expect(result.stderr).toBe(
      "shard-coverage: 1 diferença(s)\n- fora da lista: pwa apagado.e2e.ts está no plano e não no --list\n"
    );
    expect(result.status).toBe(1);
  });
});
