import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  readLists,
  renderPlan,
  testDirOf,
  weighFiles,
  workersOf,
} from "./ci-shard-plan.mjs";

const D = "chromium-desktop";

/** A `--list` report with one file per entry of `files`, each with one test on the desktop project. */
const listOf = (files) => ({
  config: {
    configFile: "/repo/apps/web/playwright.x.config.ts",
    rootDir: "/repo/apps/web/e2e",
    workers: 1,
  },
  suites: files.map((file) => ({
    file,
    specs: [],
    suites: [{ specs: [{ tests: [{ projectName: D, results: [] }] }] }],
  })),
});

describe("the test folder of a --list report", () => {
  it.each([
    ["without the config file", { rootDir: "/repo/apps/web/e2e" }],
    [
      "without the root dir",
      { configFile: "/repo/apps/web/playwright.x.config.ts" },
    ],
    ["without either", {}],
  ])("is refused %s, with the report's own message", (_, config) => {
    expect(() => testDirOf({ config })).toThrow(
      "the --list report has no config.configFile/rootDir"
    );
  });
});

describe("the order of the weighed files", () => {
  it("is by suite, then by file, whatever the order of the lists and of the files", () => {
    const files = weighFiles(
      { entries: [], unit: "ms", version: 1 },
      {
        pwa: listOf(["z.e2e.ts", "m.e2e.ts", "b.e2e.ts"]),
        zeta: listOf(["a.e2e.ts"]),
      }
    );
    expect(files.map((f) => `${f.suite}:${f.file}`)).toEqual([
      "pwa:b.e2e.ts",
      "pwa:m.e2e.ts",
      "pwa:z.e2e.ts",
      "zeta:a.e2e.ts",
    ]);
  });
});

describe("the workers of a suite", () => {
  it.each([0, -1, 1.5, Number.NaN])("refuses %s", (value) => {
    expect(() => workersOf("pwa", {}, { pwa: value })).toThrow(
      "pwa: workers must be a whole number from 1 up"
    );
  });

  it("takes 1 and a larger whole number", () => {
    expect(workersOf("pwa", {}, { pwa: 1 })).toBe(1);
    expect(workersOf("pwa", {}, { pwa: 4 })).toBe(4);
  });
});

describe("the rendered plan, with and without files that have no time", () => {
  const shards = [
    { estimatedMs: 60_000, files: { pwa: ["a.e2e.ts"] }, shard: 1 },
  ];

  it("says nothing about the median when every file has a time", () => {
    expect(renderPlan({ shards, untimed: [] })).not.toContain("Sem tempo");
  });

  it("names each file that was counted by the median", () => {
    expect(
      renderPlan({ shards, untimed: [{ file: "a.e2e.ts", suite: "pwa" }] })
    ).toContain("Sem tempo (contados pela mediana): pwa:a.e2e.ts.");
  });
});

describe("the --list pairs", () => {
  it("reads <suite>=<file>, for a suite named with a single character too", () => {
    const dir = mkdtempSync(join(tmpdir(), "shard-plan-edges-"));
    try {
      const path = join(dir, "list.json");
      writeFileSync(path, JSON.stringify({ config: { workers: 3 } }));
      expect(readLists([`a=${path}`, `pwa=${path}`])).toEqual({
        a: { config: { workers: 3 } },
        pwa: { config: { workers: 3 } },
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  it.each(["=file.json", "no-equals-sign"])("refuses %s", (pair) => {
    expect(() => readLists([pair])).toThrow(
      `--list needs <suite>=<file>, got ${pair}`
    );
  });
});
