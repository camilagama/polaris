import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { check, metricsOf, weakenings } from "./check-protegidos.ts";
import { gitEnvironment } from "./exact-count-list.mjs";

const script = fileURLToPath(new URL("check-protegidos.ts", import.meta.url));

const found = (before, after) =>
  weakenings(metricsOf(before), metricsOf(after));

const CASE = 'it("a", () => { expect(1).toBe(1); });\n';

describe("forms of weakening", () => {
  it.each([
    'it.skipIf(ci)("b", () => {});\n',
    'it.runIf(ci)("b", () => {});\n',
    'xdescribe("b", () => {});\n',
  ])("counts %s as a case turned off", (added) => {
    expect(found(CASE, `${CASE}${added}`)).toContainEqual(
      expect.stringContaining(".skip/.only")
    );
  });

  it("counts a retry turned on with no number", () => {
    expect(
      found(CASE, `${CASE}test.describe.configure({ retry: true });\n`)
    ).toContainEqual(expect.stringContaining("retry/retries"));
  });

  it("counts the quarantine marker written with a capital", () => {
    expect(found(CASE, `// Quarentena\n${CASE}`)).toContainEqual(
      expect.stringContaining("quarentena")
    );
  });

  it("counts an it.each as a case", () => {
    const table = 'it.each([1])("b %s", (n) => { expect(n).toBe(1); });\n';
    expect(found(`${CASE}${table}`, CASE)).toContainEqual(
      expect.stringContaining("perdeu casos")
    );
  });

  it.each(["expectTypeOf(a).toBeString();\n", "assertEquals(a, 1);\n"])(
    "counts the removal of %s",
    (assertion) => {
      expect(found(`${CASE}${assertion}`, CASE)).toContainEqual(
        expect.stringContaining("perdeu chamadas expect/assert")
      );
    }
  );
});

const LIST = "tests/*.test.ts\n";
const BASE = {
  "tests/a.test.ts": `${CASE}expect(2).toBe(2);\n`,
  "tests/protegidos.txt": LIST,
};
const WEAKER = { "tests/a.test.ts": CASE };

const folders = [];

afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { force: true, recursive: true });
  }
});

/** A repository with `base` committed on main and the branch `pr` checked out. */
function repository(base = BASE) {
  const cwd = mkdtempSync(path.join(tmpdir(), "protegidos-mutation-"));
  folders.push(cwd);
  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      env: gitEnvironment(),
    });
  const commit = (files) => {
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
      writeFileSync(path.join(cwd, file), content);
    }
    git("add", "-A");
    git("commit", "-q", "-m", "change");
  };
  git("init", "-q", "-b", "main");
  git("config", "commit.gpgsign", "false");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  commit(base);
  git("switch", "-q", "-c", "pr");
  return { commit, cwd, git };
}

const command = (cwd, ...args) =>
  spawnSync("bun", [script, ...args], {
    cwd,
    encoding: "utf8",
    env: gitEnvironment(),
  });

describe("the command line", () => {
  it("compares with origin/main when no base is given, and exits 1", () => {
    const { commit, cwd, git } = repository();
    git("update-ref", "refs/remotes/origin/main", "main");
    commit(WEAKER);
    const result = command(cwd);
    expect(result.stdout).toContain("perdeu chamadas expect/assert");
    expect(result.status).toBe(1);
  });

  it("takes --base also when it is the first argument", () => {
    const { commit, cwd, git } = repository();
    commit(WEAKER);
    git("update-ref", "refs/remotes/origin/main", "pr");
    const result = command(cwd, "--base", "main");
    expect(result.stdout).toContain("perdeu chamadas expect/assert");
    expect(result.status).toBe(1);
  });
});

describe("which trees are compared", () => {
  it("compares with the point where the branch left, not with the tip of the base", () => {
    const { commit, cwd, git } = repository();
    commit({ "src/other.ts": "export const x = 1;\n" });
    git("switch", "-q", "main");
    commit({ "tests/new.test.ts": CASE });
    expect(check({ base: "main", cwd, head: "pr" }).findings).toEqual([]);
  });

  it("reads the list of --list-from for a base that had none", () => {
    const { commit, cwd, git } = repository({
      "tests/a.test.ts": BASE["tests/a.test.ts"],
    });
    commit(WEAKER);
    git("switch", "-q", "-c", "list", "main");
    commit({ "tests/protegidos.txt": LIST });
    expect(
      check({ base: "main", cwd, head: "pr", listFrom: "list" }).findings
    ).toEqual(["tests/a.test.ts: perdeu chamadas expect/assert (de 2 para 1)"]);
  });
});
