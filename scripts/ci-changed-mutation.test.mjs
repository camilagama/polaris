import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { classifyChanges } from "./ci-changed.mjs";
import { gitEnvironment } from "./exact-count-list.mjs";

const script = fileURLToPath(new URL("ci-changed.mjs", import.meta.url));

describe("a path that only looks like one the browser gate skips", () => {
  it.each([
    "apps/web/src/docs/viewer.tsx",
    "apps/web/src/documents/list.tsx",
    "apps/web/public/vendor.amd",
    "packages/dbx/src/index.ts",
    "apps/web/src/server-status.ts",
    "apps/web/worker-register.ts",
    "apps/web/scripts-loader.ts",
  ])("runs the browser gate for %s", (file) => {
    expect(classifyChanges([file]).browser).toBe(true);
  });

  it("runs the e2e journeys for a source file that has .md in the middle of its name", () => {
    expect(classifyChanges(["apps/web/src/help/intro.mdx"]).e2e).toBe(true);
  });
});

describe("runtime versions and manifests", () => {
  it.each([".bun-version", "package.json"])(
    "runs the e2e journeys for %s",
    (file) => {
      expect(classifyChanges([file]).e2e).toBe(true);
    }
  );

  it("runs the dependency audit for .node-version", () => {
    expect(classifyChanges([".node-version"]).dependencies).toBe(true);
  });
});

describe("the changed paths the script reads from git", () => {
  const folders = [];

  afterEach(() => {
    for (const folder of folders.splice(0)) {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  function repository() {
    const cwd = mkdtempSync(path.join(tmpdir(), "ci-changed-"));
    folders.push(cwd);
    const git = (...args) =>
      execFileSync("git", args, { cwd, env: gitEnvironment() });
    git("init", "-q", "-b", "main");
    git("config", "commit.gpgsign", "false");
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "t");
    git("config", "diff.renames", "true");
    const commit = (files) => {
      for (const [file, content] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
        writeFileSync(path.join(cwd, file), content);
      }
      git("add", "-A");
      git("commit", "-q", "-m", "change");
    };
    return { commit, cwd, git };
  }

  function outputOf(cwd, env = {}) {
    const result = spawnSync("node", [script], {
      cwd,
      encoding: "utf8",
      env: { PATH: process.env.PATH, ...env },
    });
    expect(result.status).toBe(0);
    return Object.fromEntries(
      result.stdout
        .trim()
        .split("\n")
        .map((line) => line.split("="))
    );
  }

  const EVERYTHING = {
    browser: "true",
    database: "true",
    dependencies: "true",
    e2e: "true",
    reloads: "true",
  };
  const PROSE_ONLY = {
    browser: "false",
    database: "false",
    dependencies: "false",
    e2e: "false",
    reloads: "false",
  };

  it("keeps the old path of a renamed file", () => {
    const { commit, cwd, git } = repository();
    commit({ "apps/web/src/a.tsx": "export const a = 1;\n" });
    mkdirSync(path.join(cwd, "docs"));
    git("mv", "apps/web/src/a.tsx", "docs/a.md");
    git("commit", "-q", "-m", "move");
    expect(outputOf(cwd)).toMatchObject({ browser: "true", e2e: "true" });
  });

  it("compares with the first parent only, not with the commit before it", () => {
    const { commit, cwd } = repository();
    commit({ "README.md": "base\n" });
    commit({ "apps/web/src/a.tsx": "export const a = 1;\n" });
    commit({ "docs/a.md": "prose\n" });
    expect(outputOf(cwd)).toEqual(PROSE_ONLY);
  });

  it("runs everything when git cannot compare, as with a single commit", () => {
    const { commit, cwd } = repository();
    commit({ "README.md": "base\n" });
    expect(outputOf(cwd)).toEqual(EVERYTHING);
  });

  it("reads the repository it runs in, whatever GIT_DIR says", () => {
    const code = repository();
    code.commit({ "README.md": "base\n" });
    code.commit({ "apps/web/src/a.tsx": "export const a = 1;\n" });
    const prose = repository();
    prose.commit({ "README.md": "base\n" });
    prose.commit({ "docs/a.md": "prose\n" });
    expect(
      outputOf(code.cwd, { GIT_DIR: path.join(prose.cwd, ".git") })
    ).toMatchObject({ browser: "true", e2e: "true" });
  });
});
