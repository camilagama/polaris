import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { plant } from "./gate-exit-test-helpers.mjs";
import { trackTree } from "./track-tree.mjs";
import { missingPaths, namedPaths } from "./verify-doc-paths.mjs";

const missingIn = (files) => {
  const base = mkdtempSync(path.join(tmpdir(), "doc-paths-gaps-"));
  try {
    for (const [file, text] of Object.entries(files)) {
      plant(base, file, text);
    }
    trackTree(base);
    return Object.keys(missingPaths(base)).sort();
  } finally {
    rmSync(base, { force: true, recursive: true });
  }
};

describe("the paths a document names", () => {
  it.each(["design/nope.md", ".claude/nope.md", ".github/nope.yml"])(
    "reads a path under %s between backticks",
    (name) => {
      expect(namedPaths(`Veja \`${name}\`.`)).toEqual([{ kind: "code", name }]);
    }
  );

  it("reads a relative link to a file whose name starts like a URL scheme", () => {
    expect(namedPaths("[a](http-client.md) e [b](mailto-links.md)")).toEqual([
      { kind: "link", name: "http-client.md" },
      { kind: "link", name: "mailto-links.md" },
    ]);
  });
});

describe("where a path is looked for", () => {
  it("does not take a folder inside a workspace for a workspace", () => {
    expect(
      missingIn({
        "apps/web/src/scripts/deep.mjs": "",
        "docs/a.md": "`scripts/deep.mjs`\n",
      })
    ).toEqual(["docs/a.md → scripts/deep.mjs"]);
  });

  it("reads the Markdown of a dot folder, such as the skills", () => {
    expect(
      missingIn({ ".claude/skills/x/SKILL.md": "`scripts/nope.mjs`\n" })
    ).toEqual([".claude/skills/x/SKILL.md → scripts/nope.mjs"]);
  });
});
