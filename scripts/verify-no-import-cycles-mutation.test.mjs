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
// one Node child per test; a loaded runner can pass the default 5 s
const CHILD_PROCESS_TIMEOUT_MS = 30_000;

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
  return spawnSync(process.execPath, ["scripts/guard.mjs"], {
    cwd: root,
    encoding: "utf8",
  });
}

const loop = (folder) => ({
  [`${folder}/one.ts`]:
    'import { two } from "./two";\nexport const one = two;\n',
  [`${folder}/two.ts`]:
    'import { one } from "./one";\nexport const two = one;\n',
});

const index = (name) =>
  JSON.stringify({ exports: { ".": "./src/index.ts" }, name });

describe("loops verify-no-import-cycles has to see", () => {
  it.each([
    [
      "of imports kept only for their side effect",
      {
        "packages/lib/src/one.ts": 'import "./two";\n',
        "packages/lib/src/two.ts": 'import "./one";\n',
      },
    ],
    [
      "closed by an import() broken over lines, as the formatter writes a long one",
      {
        "packages/lib/src/one.ts":
          'export const load = () =>\n  import(\n    "./two"\n  );\n',
        "packages/lib/src/two.ts":
          'import { load } from "./one";\nexport const two = load;\n',
      },
    ],
    ["in the worker folder of an app", loop("apps/web/worker")],
    ["in the poc folder of an app", loop("apps/web/poc")],
    [
      "between two packages imported by their bare name",
      {
        "packages/a/package.json": index("@polaris/a"),
        "packages/a/src/index.ts":
          'import { b } from "@polaris/b";\nexport const a = b;\n',
        "packages/b/package.json": index("@polaris/b"),
        "packages/b/src/index.ts":
          'import { a } from "@polaris/a";\nexport const b = a;\n',
      },
    ],
  ])(
    "fails a loop %s",
    (_, files) => {
      const result = runGuard(files);

      expect(result.stderr).toContain(HEADER);
      expect(result.status).toBe(1);
    },
    CHILD_PROCESS_TIMEOUT_MS
  );
});
