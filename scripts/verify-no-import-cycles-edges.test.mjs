import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const GUARD = fileURLToPath(
  new URL("./verify-no-import-cycles.mjs", import.meta.url)
);
const HEADER = "Circular runtime imports found:";

const created = [];

afterEach(() => {
  for (const folder of created.splice(0)) {
    rmSync(folder, { force: true, recursive: true });
  }
});

/** The guard reads its own repository root, so the case copies it to `<tmp>/scripts/` and plants the tree around it. */
function runGuard(files) {
  const root = mkdtempSync(path.join(tmpdir(), "polaris-import-cycles-"));
  created.push(root);
  for (const folder of ["scripts", "packages", "apps"]) {
    mkdirSync(path.join(root, folder));
  }
  copyFileSync(GUARD, path.join(root, "scripts", "guard.mjs"));
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  const result = spawnSync(process.execPath, ["scripts/guard.mjs"], {
    cwd: root,
    encoding: "utf8",
    timeout: 30_000,
  });
  return {
    status: result.status,
    stderr: result.stderr,
    stdout: result.stdout,
  };
}

const file = (name) => `packages/lib/src/${name}.ts`;
const shown = (name) => path.join("packages", "lib", "src", `${name}.ts`);
const imports = (...names) =>
  `${names.map((name) => `import { ${name} } from "./${name}";`).join("\n")}\nexport const value = 1;\n`;
const leaf = "export const value = 1;\n";
const bullets = (stderr) => stderr.match(/^- /gm) ?? [];

describe("verify-no-import-cycles: where a loop of more than two files is closed", () => {
  it("names every file of a loop of three, not only the two that close it", () => {
    const result = runGuard({
      [file("a")]: imports("b"),
      [file("b")]: imports("c"),
      [file("c")]: imports("a"),
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(HEADER);
    for (const name of ["a", "b", "c"]) {
      expect(result.stderr).toContain(shown(name));
    }
    expect(bullets(result.stderr)).toHaveLength(1);
  });

  it("names the loop reached through a file that is not in it, and leaves that file out", () => {
    const result = runGuard({
      [file("a")]: imports("b"),
      [file("b")]: imports("c"),
      [file("c")]: imports("d"),
      [file("d")]: imports("b"),
      [file("entry")]: imports("a"),
    });

    expect(result.status).toBe(1);
    for (const name of ["b", "c", "d"]) {
      expect(result.stderr).toContain(shown(name));
    }
    expect(result.stderr).not.toContain(shown("a"));
    expect(result.stderr).not.toContain(shown("entry"));
    expect(bullets(result.stderr)).toHaveLength(1);
  });

  it("reports two loops that do not touch as two", () => {
    const result = runGuard({
      [file("a")]: imports("b"),
      [file("b")]: imports("a"),
      [file("c")]: imports("d"),
      [file("d")]: imports("c"),
    });

    expect(result.status).toBe(1);
    expect(bullets(result.stderr)).toHaveLength(2);
    for (const name of ["a", "b", "c", "d"]) {
      expect(result.stderr).toContain(shown(name));
    }
  });

  it("leaves out a file that imports the loop and is not imported back", () => {
    const result = runGuard({
      [file("a")]: imports("b", "c"),
      [file("b")]: imports("c"),
      [file("c")]: imports("a"),
      [file("later")]: imports("a"),
    });

    expect(result.status).toBe(1);
    expect(result.stderr).not.toContain(shown("later"));
    expect(bullets(result.stderr)).toHaveLength(1);
  });

  it("passes a diamond, where two paths meet in the same file without closing a loop", () => {
    const result = runGuard({
      [file("a")]: imports("b", "c"),
      [file("b")]: imports("d"),
      [file("c")]: imports("d"),
      [file("d")]: leaf,
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      "No circular runtime imports across 4 source files."
    );
    expect(result.stderr).toBe("");
  });
});
