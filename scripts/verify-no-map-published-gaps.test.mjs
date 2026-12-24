import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { plant } from "./gate-exit-test-helpers.mjs";
import { findPublishedMaps } from "./verify-no-map-published.mjs";

const SCRIPT = fileURLToPath(
  new URL("./verify-no-map-published.mjs", import.meta.url)
);
// one Node child; a loaded runner can pass the default 5 s
const CHILD_PROCESS_TIMEOUT_MS = 30_000;
const directories = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

const folder = (files) => {
  const directory = mkdtempSync(path.join(tmpdir(), "no-map-gaps-"));
  directories.push(directory);
  for (const [relative, content] of Object.entries(files)) {
    plant(directory, relative, content);
  }
  return directory;
};

const problemsWith = (assetsignore, files) =>
  findPublishedMaps(
    folder({
      ".assetsignore": assetsignore,
      "index.html": "<!doctype html>",
      ...files,
    })
  ).problems;

const published = (file) => `${file}: a source map that would be published`;
const NOTHING_IGNORED = "wrangler.json\n";

describe("a pattern of .assetsignore leaves out only what the platform leaves out", () => {
  it.each([
    ["a slash in the middle anchors it", "assets/*.map\n", "old/assets/x.map"],
    ["a name is not the end of another name", "foo.map\n", "assets/barfoo.map"],
    ["a name is not its own prefix", "app.js\n", "assets/app.js.map"],
    ["a path is not its own prefix", "/assets/app.js\n", "assets/app.js.map"],
  ])("%s", (_, assetsignore, file) => {
    expect(problemsWith(assetsignore, { [file]: "{}" })).toEqual([
      published(file),
    ]);
  });

  it("takes the dot of a pattern literally, so a folder that ends in `map` is still scanned", () => {
    expect(
      problemsWith("*.map\n", {
        "assets/heatmap/chunk.js": "//# sourceMappingURL=data:,x",
      })
    ).toEqual([
      "assets/heatmap/chunk.js: carries its source map inline (sourceMappingURL=data:)",
    ]);
  });

  it.each(["assets/security_headers-1a2b.js.map", ".well-known/app.js.map"])(
    "publishes %s, which is not a file that configures the upload",
    (file) => {
      expect(problemsWith(NOTHING_IGNORED, { [file]: "{}" })).toEqual([
        published(file),
      ]);
    }
  );
});

describe("a source map in disguise", () => {
  it.each([
    ["a module script", "assets/worker.mjs", "//# sourceMappingURL=data:,x"],
    [
      "the older `//@` comment",
      "assets/old.js",
      "//@ sourceMappingURL=data:,x",
    ],
  ])("is found inline in %s", (_, file, content) => {
    expect(problemsWith(NOTHING_IGNORED, { [file]: content })).toEqual([
      `${file}: carries its source map inline (sourceMappingURL=data:)`,
    ]);
  });

  it.each([
    [
      "with the source text and no mappings",
      "assets/a.json",
      '{"sourcesContent":["x"]}',
    ],
    ["with a space before the colon", "assets/a.json", '{"mappings" : "AAAA"}'],
    ["at the root of the build", "stats.json", '{"mappings":"AAAA"}'],
  ])("is found in a JSON file %s", (_, file, content) => {
    expect(problemsWith(NOTHING_IGNORED, { [file]: content })).toEqual([
      `${file}: looks like a source map under another name`,
    ]);
  });
});

describe("the client build", () => {
  it("is not recognised by an index.html that sits in a folder", () => {
    const directory = folder({
      ".assetsignore": "*.map\n",
      "labs/index.html": "<!doctype html>",
    });
    expect(findPublishedMaps(directory).problems).toEqual([
      `${directory}: no index.html, so this is not the client build of apps/web`,
    ]);
  });

  it(
    "fails the command when there is a single problem",
    () => {
      const directory = folder({
        ".assetsignore": NOTHING_IGNORED,
        "assets/x.js.map": "{}",
        "index.html": "<!doctype html>",
      });
      const run = spawnSync(process.execPath, [SCRIPT, directory], {
        encoding: "utf8",
      });
      expect(run.status).toBe(1);
      expect(run.stderr).toContain("No-source-map-published check failed (1):");
    },
    CHILD_PROCESS_TIMEOUT_MS
  );
});
