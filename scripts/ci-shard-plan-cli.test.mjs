import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("./ci-shard-plan.mjs", import.meta.url));

describe("a linha de comando do plano de shards", () => {
  let repo;

  const file = (name) => path.join(repo, name);
  const write = (name, value) => {
    writeFileSync(file(name), JSON.stringify(value));
    return file(name);
  };

  const list = (testDir, names) => ({
    config: {
      configFile: file("apps/web/playwright.x.config.ts"),
      rootDir: file(`apps/web/${testDir}`),
      workers: 1,
    },
    suites: names.map((name) => ({
      file: name,
      specs: [{ tests: [{ projectName: "p", results: [] }] }],
    })),
  });

  const run = (...args) =>
    spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: repo,
      encoding: "utf8",
    });

  const planArgs = (offline = ["a.e2e.ts", "b.e2e.ts"]) => [
    "--shards",
    "4",
    "--list",
    `offline-poc=${write("offline.json", list("e2e", offline))}`,
    "--list",
    `pwa=${write("pwa.json", list("e2e-pwa", ["d.e2e.ts"]))}`,
    "--durations",
    write("durations.json", {
      entries: [
        { file: "a.e2e.ts", ms: 4000, project: "p", suite: "offline-poc" },
        { file: "d.e2e.ts", ms: 1000, project: "p", suite: "pwa" },
      ],
    }),
    "--selection",
    write("selection.json", {
      full: false,
      specs: ["apps/web/e2e/a.e2e.ts", "apps/web/e2e-pwa/d.e2e.ts"],
    }),
    "--out",
    file("plan.json"),
  ];

  const filters = (shard, suite) =>
    run("--filters", file("plan.json"), "--shard", shard, "--suite", suite);

  beforeEach(() => {
    repo = realpathSync(mkdtempSync(path.join(tmpdir(), "shard-plan-cli-")));
  });

  afterEach(() => {
    rmSync(repo, { force: true, recursive: true });
  });

  it("grava em --out o plano das duas suítes, só com o que a seleção pede", () => {
    const result = run(...planArgs());
    expect(result.status, result.stderr).toBe(0);
    const plan = JSON.parse(readFileSync(file("plan.json"), "utf8"));
    expect(plan.shards.map((shard) => shard.files)).toEqual([
      { "offline-poc": ["a.e2e.ts"] },
      { pwa: ["d.e2e.ts"] },
    ]);
    expect(plan.unlisted).toEqual([]);
  });

  it("--filters imprime os arquivos do shard pedido, e não os de outro", () => {
    expect(run(...planArgs()).status).toBe(0);
    expect(filters("1", "offline-poc").stdout).toBe("//e2e/a\\.e2e\\.ts$/\n");
    expect(filters("2", "pwa").stdout).toBe("//e2e-pwa/d\\.e2e\\.ts$/\n");
    const none = filters("2", "offline-poc");
    expect(none.status, none.stderr).toBe(0);
    expect(none.stdout).toBe("");
  });

  it("--filters de um shard que o plano não tem falha, em vez de sair sem arquivo", () => {
    expect(run(...planArgs()).status).toBe(0);
    const result = filters("9", "pwa");
    expect(result.stderr).toBe("the plan has no shard 9\n");
    expect(result.status).toBe(1);
  });

  it("recusa a lista sem teste nenhum e não grava plano", () => {
    const result = run(...planArgs([]));
    expect(result.stderr).toBe("offline-poc: the --list has no test\n");
    expect(result.status).toBe(1);
    expect(() => readFileSync(file("plan.json"))).toThrow("ENOENT");
  });
});
