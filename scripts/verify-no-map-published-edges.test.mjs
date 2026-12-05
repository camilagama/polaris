import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  findPublishedMaps,
  readIgnoreRules,
} from "./verify-no-map-published.mjs";

const SNIFF_LIMIT_BYTES = 20 * 1024 * 1024;
const directories = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

/** A client folder with exactly these files, and an `.assetsignore` that keeps the `.map` files out. */
const client = (files) => {
  const directory = mkdtempSync(path.join(tmpdir(), "no-map-edges-"));
  directories.push(directory);
  for (const [relative, content] of Object.entries({
    ".assetsignore": "*.map\n",
    ...files,
  })) {
    const file = path.join(directory, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return directory;
};

/** A JSON file of exactly `bytes` bytes that is a source map by its keys. */
const mapOfSize = (bytes) => {
  const head = '{"mappings":"';
  const tail = '"}';
  return head + "A".repeat(bytes - head.length - tail.length) + tail;
};

const NO_INDEX = "no index.html, so this is not the client build of apps/web";

describe("the comments of .assetsignore", () => {
  it("are skipped whatever they say, even a comment that reads like a pattern this check refuses", () => {
    const { isIgnored, problems } = readIgnoreRules(
      "# why are the maps hidden?\n# [a-z]*.map and **/*.map\n#!negation\n*.map\n"
    );
    expect(problems).toEqual([]);
    expect(isIgnored("assets/index.js.map")).toBe(true);
    expect(isIgnored("assets/index.js")).toBe(false);
  });
});

describe("the lines of .assetsignore", () => {
  it("are read without the spaces and the CRLF around them", () => {
    const { isIgnored, problems } = readIgnoreRules(
      "  *.map  \r\n\t\r\n  # a comment with spaces before it\r\n"
    );
    expect(problems).toEqual([]);
    expect(isIgnored("assets/index.js.map")).toBe(true);
  });

  it("leave a file out when any one of them says so, not only when all do", () => {
    const { isIgnored } = readIgnoreRules("*.map\nlegacy\n");
    expect(isIgnored("assets/index.js.map")).toBe(true);
    expect(isIgnored("legacy/old.js")).toBe(true);
    expect(isIgnored("assets/index.js")).toBe(false);
  });
});

describe("a JSON file that may be a source map", () => {
  it("is read after the white space that may open it", () => {
    const build = client({
      "assets/spaced.json": `\n  ${mapOfSize(64)}`,
      "index.html": "<!doctype html>",
    });
    expect(findPublishedMaps(build).problems).toEqual([
      "assets/spaced.json: looks like a source map under another name",
    ]);
  });

  it("is read when it is exactly 20 MiB, and left alone one byte over", () => {
    const exact = client({
      "assets/exact.json": mapOfSize(SNIFF_LIMIT_BYTES),
      "index.html": "<!doctype html>",
    });
    expect(findPublishedMaps(exact).problems).toEqual([
      "assets/exact.json: looks like a source map under another name",
    ]);
    const over = client({
      "assets/over.json": mapOfSize(SNIFF_LIMIT_BYTES + 1),
      "index.html": "<!doctype html>",
    });
    expect(findPublishedMaps(over).problems).toEqual([]);
  });
});

describe("the index.html of the client build", () => {
  it("is asked for by name: a build with other files and no index.html fails", () => {
    const build = client({ "assets/index-AbC123.js": "export{}" });
    expect(findPublishedMaps(build).problems).toEqual([
      `${build}: ${NO_INDEX}`,
    ]);
  });

  it("is found when it is the only published file", () => {
    const build = client({ "index.html": "<!doctype html>" });
    expect(findPublishedMaps(build).problems).toEqual([]);
  });
});
