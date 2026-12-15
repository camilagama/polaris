import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  playwrightCoreDir,
  VISUAL_BROWSER_VERSION,
  VISUAL_IMAGE,
  VISUAL_PLAYWRIGHT_VERSION,
  VISUAL_SPEC,
  visualSpecMayRun,
} from "./visual-browser";

const require = createRequire(import.meta.url);
const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

const testManifest = require.resolve("@playwright/test/package.json");

describe("the browser of the visual regression", () => {
  // a bump of Playwright without the image would connect a client to a server of another version, and the other way
  // round would draw the baselines with another Chromium
  it("is the image of the Playwright the lockfile installs", () => {
    expect(readJson(testManifest).version).toBe(VISUAL_PLAYWRIGHT_VERSION);
    expect(VISUAL_IMAGE).toMatch(
      new RegExp(
        `^mcr\\.microsoft\\.com/playwright:v${VISUAL_PLAYWRIGHT_VERSION.replaceAll(".", "\\.")}-noble@sha256:[0-9a-f]{64}$`
      )
    );
  });

  it("names the Chromium of that Playwright", () => {
    const browsers = readJson(join(playwrightCoreDir(), "browsers.json"))
      .browsers as { browserVersion?: string; name: string }[];
    expect(
      browsers.find((browser) => browser.name === "chromium")?.browserVersion
    ).toBe(VISUAL_BROWSER_VERSION);
  });
});

describe("visualSpecMayRun", () => {
  it("is false when every file named leaves the visual spec out", () => {
    expect(visualSpecMayRun(["e2e-pwa/a.e2e.ts"])).toBe(false);
    expect(visualSpecMayRun(["a.e2e.ts", "b.e2e.ts"])).toBe(false);
  });

  it("is true when the visual spec is among the files", () => {
    expect(visualSpecMayRun(["a.e2e.ts", "e2e-pwa/ui-visual.e2e.ts"])).toBe(
      true
    );
  });

  it("is true when a fragment of the visual spec path is named", () => {
    expect(visualSpecMayRun(["visual.e2e.ts"])).toBe(true);
    expect(visualSpecMayRun(["e2e-pwa/ui-visual"])).toBe(true);
    expect(visualSpecMayRun(["e2e-pwa/visual.e2e.ts"])).toBe(false);
    expect(visualSpecMayRun(["apps/web/e2e-pwa/ui-visual.e2e.ts"])).toBe(true);
  });

  it("is true when no file is named, so a run of everything still starts the image", () => {
    expect(visualSpecMayRun([])).toBe(true);
  });

  it("is true when a flag value can still select the visual spec", () => {
    expect(visualSpecMayRun(["--grep", "x"])).toBe(true);
    expect(visualSpecMayRun(["--grep", "x", "a.e2e.ts"])).toBe(true);
  });

  // the strings are what `filtersOf` (scripts/ci-shard-plan.mjs) builds for a shard: the CI passes these, not paths
  it("reads the escaped filters the CI passes", () => {
    expect(visualSpecMayRun(["//e2e-pwa/home\\.e2e\\.ts$/"])).toBe(false);
    expect(
      visualSpecMayRun([
        "//e2e-pwa/home\\.e2e\\.ts$/",
        "//e2e-pwa/sale-columns\\.e2e\\.ts$/",
      ])
    ).toBe(false);
    expect(visualSpecMayRun(["//e2e-pwa/ui-visual\\.e2e\\.ts$/"])).toBe(true);
    expect(
      visualSpecMayRun([
        "//e2e-pwa/home\\.e2e\\.ts$/",
        "//e2e-pwa/ui-visual\\.e2e\\.ts$/",
      ])
    ).toBe(true);
  });

  it("reads a folder and an escaped bracket in the path", () => {
    expect(visualSpecMayRun(["//e2e-pwa/sub/p-2\\[id\\]\\.e2e\\.ts$/"])).toBe(
      false
    );
  });

  it("starts the image for a regex it does not read", () => {
    expect(visualSpecMayRun(["/e2e-pwa/ui\\Wvisual\\.e2e\\.ts$/"])).toBe(true);
    expect(visualSpecMayRun(["/e2e-pwa/.*\\.e2e\\.ts$/"])).toBe(true);
    expect(visualSpecMayRun(["//e2e-pwa/(a|b)\\.e2e\\.ts$/"])).toBe(true);
  });

  it("does not count the value of --project as a file", () => {
    expect(
      visualSpecMayRun(["--project", "chromium-desktop", "a.e2e.ts"])
    ).toBe(false);
    expect(visualSpecMayRun(["--project=chromium-desktop", "a.e2e.ts"])).toBe(
      false
    );
    expect(visualSpecMayRun(["--project", "chromium-desktop"])).toBe(true);
  });
});

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const webRoot = fileURLToPath(new URL("..", import.meta.url));
const CI_WORKFLOW = ".github/workflows/ci.yml";
const IMAGE_STEP_NAME = "Visual image (pull with a deadline)";
const STEP_ITEM = /^ {6}- /m;
const YAML_COMMENT_LINE = /^\s*#.*$/gm;
const GREP_METACHARACTER = /[\\^$.*+?()[\]{}|]/;
const SHARD_LIST_GREP = /grep -q '([^']*)' "\$RUNNER_TEMP\/shard\/pwa\.txt"/;

function imageStepOf(workflow: string) {
  const start = workflow.indexOf(`- name: ${IMAGE_STEP_NAME}`);
  if (start === -1) {
    throw new Error(
      `${CI_WORKFLOW} has no step named "${IMAGE_STEP_NAME}"; if it was renamed, update IMAGE_STEP_NAME in apps/web/scripts/visual-browser.test.ts`
    );
  }
  const afterName = workflow.indexOf("\n", start) + 1;
  const rest = workflow.slice(afterName);
  const next = rest.search(STEP_ITEM);
  return (next === -1 ? rest : rest.slice(0, next)).replace(
    YAML_COMMENT_LINE,
    ""
  );
}

function e2eSpecsOf(directory: string): string[] {
  return readdirSync(join(webRoot, directory), { recursive: true })
    .map((entry) => `${directory}/${String(entry).replaceAll("\\", "/")}`)
    .filter((path) => path.endsWith(".e2e.ts"));
}

function shardGrepPatternOf(workflow: string) {
  const match = SHARD_LIST_GREP.exec(imageStepOf(workflow));
  if (!match) {
    throw new Error(
      `the step "${IMAGE_STEP_NAME}" of ${CI_WORKFLOW} no longer decides with grep -q '<pattern>' "$RUNNER_TEMP/shard/pwa.txt"; without that line the step never skips the shards with no visual spec, or the image is pulled with no deadline inside test:pwa. Restore the line, or update SHARD_LIST_GREP in apps/web/scripts/visual-browser.test.ts`
    );
  }
  return match[1] ?? "";
}

describe("the CI step that pulls the visual image", () => {
  const workflow = readFileSync(join(repoRoot, CI_WORKFLOW), "utf8");

  it("decides with a pattern that matches the visual spec", () => {
    const pattern = shardGrepPatternOf(workflow);
    expect(
      pattern,
      `the grep of "${IMAGE_STEP_NAME}" in ${CI_WORKFLOW} is empty`
    ).not.toBe("");
    expect(
      GREP_METACHARACTER.test(pattern),
      `the grep '${pattern}' of "${IMAGE_STEP_NAME}" in ${CI_WORKFLOW} has a regular expression character, which grep -q and RegExp read differently; keep it a plain fragment of VISUAL_SPEC`
    ).toBe(false);
    expect(
      VISUAL_SPEC.includes(pattern),
      `the grep '${pattern}' of "${IMAGE_STEP_NAME}" in ${CI_WORKFLOW} does not match VISUAL_SPEC ("${VISUAL_SPEC}"); update the pattern there, or VISUAL_SPEC in apps/web/scripts/visual-browser.ts, so both name the same spec`
    ).toBe(true);
    const alsoMatched = e2eSpecsOf("e2e-pwa").filter(
      (path) => path !== VISUAL_SPEC && path.includes(pattern)
    );
    expect(
      alsoMatched,
      `the grep '${pattern}' of "${IMAGE_STEP_NAME}" in ${CI_WORKFLOW} also matches ${alsoMatched.join(", ")}, so a shard with no visual spec would pull the image; make the pattern longer, a fragment that only ${VISUAL_SPEC} has`
    ).toEqual([]);
  });

  it("names a spec file that exists", () => {
    expect(
      existsSync(join(webRoot, VISUAL_SPEC)),
      `VISUAL_SPEC ("${VISUAL_SPEC}") in apps/web/scripts/visual-browser.ts is not a file under apps/web; point it at the visual spec`
    ).toBe(true);
  });

  it("fails with the fix when the step or its grep is missing", () => {
    expect(() => shardGrepPatternOf("steps:\n      - name: Other\n")).toThrow(
      IMAGE_STEP_NAME
    );
    const grepLine = `grep -q 'ui-visual' "$RUNNER_TEMP/shard/pwa.txt"`;
    const step = (body: string, next: string) =>
      `      - name: ${IMAGE_STEP_NAME}\n        run: |\n${body}\n${next}\n        run: |\n          ${grepLine}\n`;
    const decides = "no longer decides with grep -q";
    expect(() =>
      shardGrepPatternOf(step("          echo hi", "      - name: Next"))
    ).toThrow(decides);
    expect(() =>
      shardGrepPatternOf(
        step("          echo hi", "      - working-directory: apps/web")
      )
    ).toThrow(decides);
    expect(() =>
      shardGrepPatternOf(step(`          # ${grepLine}`, "      - uses: x"))
    ).toThrow(decides);
    expect(
      shardGrepPatternOf(step(`          ${grepLine}`, "      - uses: x"))
    ).toBe("ui-visual");
  });
});
