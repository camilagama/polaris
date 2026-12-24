import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findLabProblems } from "./verify-no-lab-in-build.mjs";

const folders = [];

afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { force: true, recursive: true });
  }
});

const SHELL = {
  "client/assets/index-AbC.js": "export const a = 1;",
  "client/index.html": "<!doctype html>",
};

function problemsOf(files) {
  const directory = mkdtempSync(path.join(tmpdir(), "lab-mutation-"));
  folders.push(directory);
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(directory, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return findLabProblems(directory).problems;
}

describe("a lab chunk the name alone gives away", () => {
  it.each([
    // at the top of the build, only the folder offline-poc/ is the lab build that is left out
    ["offline-poc-AbC.js", "offline-poc"],
    ["client/assets/sale-outbox-lab-AbC.js", "outbox-lab"],
    ["client/assets/sale_screens-lab-AbC.js", "screens-lab"],
    ["client/assets/ui-galeria-AbC.js", "ui-galeria"],
    ["client/assets/ui-pecas-do-shell-AbC.js", "ui-pecas-do-shell"],
  ])("fails for the file %s", (file, lab) => {
    expect(problemsOf({ ...SHELL, [file]: "export const a = 1;" })).toEqual([
      `${file}: the file is named after the lab ${lab}`,
    ]);
  });
});

describe("a build that proves nothing", () => {
  it("fails when the only file with .js in the name is JSON", () => {
    expect(
      problemsOf({
        "client/index.html": "<!doctype html>",
        "client/manifest.json": "{}",
      })
    ).toContainEqual(expect.stringContaining("no script found"));
  });

  it("fails when there is a page but no index.html", () => {
    expect(
      problemsOf({
        "client/assets/index-AbC.js": "export const a = 1;",
        "client/offline.html": "<!doctype html>",
      })
    ).toContainEqual(expect.stringContaining("no index.html"));
  });

  it("fails for a source map with no list of sources", () => {
    expect(
      problemsOf({
        ...SHELL,
        "client/assets/index-AbC.js.map": '{"version":3}',
      })
    ).toEqual([
      'client/assets/index-AbC.js.map: source map has no "sources" list',
    ]);
  });
});
