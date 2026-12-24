import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { gitEnvironment } from "./exact-count-list.mjs";
import {
  checkRepository,
  isRegistryVersion,
  overrideProblems,
  RUNBOOK,
} from "./verify-dependency-overrides.mjs";

const script = fileURLToPath(
  new URL("verify-dependency-overrides.mjs", import.meta.url)
);

const HEADER = `## Overrides vigentes

| Override | Desde | Motivo | Remover quando |
| --- | --- | --- | --- |
`;
const table = (...rows) => `${HEADER}${rows.join("\n")}\n`;
const row = (override, since = "01/10", reason = "aviso", until = "sair") =>
  `| ${override} | ${since} | ${reason} | ${until} |`;

const problems = (runbook, rootPackage = {}, workspacePackages = {}) =>
  overrideProblems({ rootPackage, runbook, workspacePackages });

const GONE =
  /a linha do override gone@1\.0\.0 não tem override igual no package\.json raiz/;

describe("a value that only starts like a version", () => {
  it.each(["1password/op-js", "1.2.3 owner/repo", "-", "1.0.0 -", "- 2.0.0"])(
    "is not a version of the registry: %s",
    (value) => {
      expect(isRegistryVersion(value)).toBe(false);
    }
  );
});

describe("what the table has to say", () => {
  it.each([
    ["Desde", row("`zod: 4.6.7`", "")],
    ["Motivo", row("`zod: 4.6.7`", "01/10", "")],
  ])("refuses a row with an empty %s", (column, line) => {
    expect(
      problems(table(line), { overrides: { zod: "4.6.7" } })
    ).toContainEqual(expect.stringContaining(`está sem "${column}"`));
  });

  it.each(["zod: 4.6.7", "só texto"])(
    "refuses a row that does not write the override between backticks: %s",
    (cell) => {
      expect(problems(table(row(cell)))).toContainEqual(
        expect.stringContaining(`a linha "${cell}" não diz o override como`)
      );
    }
  );

  it("takes the parent only from `só sob`, so another wording does not match", () => {
    const found = problems(table(row("`undici: 7.30.1` sob `miniflare`")), {
      overrides: { miniflare: { undici: "7.30.1" } },
    });
    expect(found).toContainEqual(
      expect.stringContaining(
        "o override undici@7.30.1 só sob miniflare não está na tabela"
      )
    );
  });

  it("still reads a stale row that ends in spaces", () => {
    expect(problems(table(`${row("`gone: 1.0.0`")}   `))).toContainEqual(
      expect.stringMatching(GONE)
    );
  });

  it("still reads a stale row under a subheading of the section", () => {
    const runbook = `${table()}\n### Antigos\n\n| Override | Desde | Motivo | Remover quando |\n| --- | --- | --- | --- |\n${row("`gone: 1.0.0`")}\n`;
    expect(problems(runbook)).toContainEqual(expect.stringMatching(GONE));
  });

  it("refuses resolutions in a workspace package, as it refuses overrides", () => {
    expect(
      problems(
        table(),
        {},
        { "apps/web/package.json": { resolutions: { zod: "4.6.7" } } }
      )
    ).toContainEqual(
      expect.stringContaining(
        'apps/web/package.json: "resolutions" fora do package.json raiz'
      )
    );
  });
});

describe("over a repository on disk", () => {
  const folders = [];

  afterEach(() => {
    for (const folder of folders.splice(0)) {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  function repository(files) {
    const cwd = mkdtempSync(path.join(tmpdir(), "overrides-"));
    folders.push(cwd);
    for (const [relative, content] of Object.entries({
      "package.json": "{}",
      [RUNBOOK]: table(),
      ...files,
    })) {
      mkdirSync(path.dirname(path.join(cwd, relative)), { recursive: true });
      writeFileSync(path.join(cwd, relative), content);
    }
    const git = (...args) =>
      execFileSync("git", args, { cwd, env: gitEnvironment() });
    git("init", "-q");
    git("add", "-A");
    return cwd;
  }

  const run = (cwd) => spawnSync("node", [script, cwd], { encoding: "utf8" });

  it("finds an override in a package of packages/", () => {
    const cwd = repository({
      "packages/domain/package.json": '{"overrides":{"zod":"4.6.7"}}',
    });
    expect(checkRepository(cwd)).toContainEqual(
      expect.stringContaining('packages/domain/package.json: "overrides"')
    );
  });

  it("exits 1 on the single problem of the directory given", () => {
    const result = run(repository({ [RUNBOOK]: table(row("`gone: 1.0.0`")) }));
    expect(result.stderr).toMatch(GONE);
    expect(result.stderr).toContain("1 problema(s) nos overrides.");
    expect(result.status).toBe(1);
  });

  it("exits 0 when the directory given has nothing wrong", () => {
    const result = run(repository({}));
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });
});
