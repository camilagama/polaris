import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { plant, runOn } from "./gate-exit-test-helpers.mjs";
import {
  checkSource,
  extractYamlComments,
} from "./verify-no-history-comments.mjs";

const SCRIPT = fileURLToPath(
  new URL("./verify-no-history-comments.mjs", import.meta.url)
);
// one Node child per case; a loaded runner can pass the default 5 s
const CHILD_PROCESS_TIMEOUT_MS = 30_000;

const found = (source) => checkSource(source).map(({ match }) => match);

describe("what a comment may not say", () => {
  it("refuses a short pull request number after `PR #`, with a space", () => {
    expect(found("// visto no PR #45")).toEqual(["PR #45"]);
  });

  it("reads a date that follows a closed curly quote", () => {
    expect(found("// o rótulo “Vence” mudou em 24/10/2026")).toEqual([
      "24/10/2026",
    ]);
  });
});

describe("where the scanner keeps finding comments", () => {
  it.each([
    [
      "after a division that follows a parenthesis",
      "const half = (a + b) / 2; // t1234",
    ],
    [
      "after a division by a name that ends like a keyword",
      "const share = days_of / total; // t1234",
    ],
    [
      "on the line after an apostrophe in JSX text",
      "const a = <p>rock 'n roll</p>;\n// t1234",
    ],
    [
      "after a regex with a slash and a quote inside a class",
      'const separator = /[/"]/; // t1234',
    ],
    [
      "inside JSX text that starts with a slash",
      "const a = <small>/mês {/* t1234 */}</small>;",
    ],
    [
      "inside a template expression, after an object closes",
      ["const s = `$", "{fn({ a: 1 }) /* t1234 */}`;"].join(""),
    ],
  ])("%s", (_, source) => {
    expect(found(source)).toEqual(["t1234"]);
  });
});

describe("the YAML reader", () => {
  it("keeps a blank line inside a block scalar, so its quote cannot swallow the comment after it", () => {
    const source = 'run: |\n  echo a\n\n  - "\nnext: 1 # t1234\n';
    expect(extractYamlComments(source)).toEqual([{ line: 5, text: " t1234" }]);
  });

  it("does not take a `|` at the end of an open quoted line for a block scalar", () => {
    const source = 'run: "a: |\n  b" # t1234\n';
    expect(extractYamlComments(source)).toEqual([{ line: 2, text: " t1234" }]);
  });
});

describe("the exit code of verify-no-history-comments", () => {
  // the script judges the repository it sits in, so the case runs a copy of it inside a planted tree
  const run = (files) => {
    const base = realpathSync(
      mkdtempSync(path.join(tmpdir(), "history-comments-exit-"))
    );
    try {
      mkdirSync(path.join(base, "scripts"));
      const copy = path.join(base, "scripts", path.basename(SCRIPT));
      copyFileSync(SCRIPT, copy);
      writeFileSync(path.join(base, "clean.ts"), "// the reason\n");
      for (const [file, source] of Object.entries(files)) {
        plant(base, file, source);
      }
      return runOn(copy, base);
    } finally {
      rmSync(base, { force: true, recursive: true });
    }
  };

  it(
    "exits 0 and says so when no comment carries history",
    () => {
      const clean = run({});
      expect(clean.status).toBe(0);
      expect(clean.stderr).toBe("");
      expect(clean.stdout).toContain("Nenhum comentário com histórico.");
    },
    CHILD_PROCESS_TIMEOUT_MS
  );

  it(
    "exits 1 naming the file and the line when a single comment carries history",
    () => {
      const dirty = run({ "src/a.ts": "const a = 1; // t1234\n" });
      expect(dirty.status).toBe(1);
      expect(dirty.stderr).toContain(
        'src/a.ts:1: id de tarefa em comentário ("t1234").'
      );
      expect(dirty.stderr).toContain("1 comentário(s) com histórico.");
      expect(dirty.stdout).not.toContain("Nenhum comentário");
    },
    CHILD_PROCESS_TIMEOUT_MS
  );
});
