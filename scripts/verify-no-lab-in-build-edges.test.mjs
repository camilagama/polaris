import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  findLabProblems,
  LAB_MODULES,
  LAB_SOURCE_DIRECTORIES,
} from "./verify-no-lab-in-build.mjs";

const directories = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

const MAP = "client/assets/index-AbC123.js.map";

/** A build that is clean but for its source map, which lists the `sources` it is given. */
function buildWithSources(sources) {
  const directory = mkdtempSync(path.join(tmpdir(), "no-lab-edges-"));
  directories.push(directory);
  const files = {
    "client/assets/index-AbC123.js": "export const shell = 1;",
    [MAP]: JSON.stringify({ sources, version: 3 }),
    "client/index.html":
      "<!doctype html><script src=/assets/index-AbC123.js></script>",
  };
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(directory, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return directory;
}

const problemsOf = (sources) =>
  findLabProblems(buildWithSources(sources)).problems;

const OUTSIDE_THE_LAB_FOLDERS = LAB_MODULES.filter(
  (name) => !LAB_SOURCE_DIRECTORIES.includes(name)
);

describe("a source map that lists a lab module", () => {
  it("fails for every lab module that sits outside the lab folders, by its file name alone", () => {
    expect(OUTSIDE_THE_LAB_FOLDERS.length).toBeGreaterThan(0);
    for (const name of OUTSIDE_THE_LAB_FOLDERS) {
      const source = `../../src/shell/${name}.ts`;

      expect(problemsOf([source])).toEqual([
        `${MAP}: source map lists the lab module ${source}`,
      ]);
    }
  });

  it("names only the lab modules, not the sources around them", () => {
    const lab = `../../src/shell/${OUTSIDE_THE_LAB_FOLDERS[0]}.ts`;

    expect(
      problemsOf(["../../src/main.tsx", lab, "../../src/sales/sale-page.tsx"])
    ).toEqual([`${MAP}: source map lists the lab module ${lab}`]);
  });

  it("lets a module through whose name only contains the name of a lab", () => {
    expect(
      problemsOf([`../../src/shell/my-${OUTSIDE_THE_LAB_FOLDERS[0]}s.ts`])
    ).toEqual([]);
  });
});
