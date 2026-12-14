import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  playwrightCoreDir,
  VISUAL_BROWSER_VERSION,
  VISUAL_IMAGE,
  VISUAL_PLAYWRIGHT_VERSION,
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
