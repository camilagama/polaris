import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gitEnvironment } from "./exact-count-list.mjs";

const repository = fileURLToPath(new URL("..", import.meta.url));
const jsonc = /("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\/|,(?=\s*[}\]])/g;
const config = readFileSync(path.join(repository, "biome.jsonc"), "utf8")
  .replace(jsonc, (_match, string) => string ?? "")
  .replace(jsonc, (_match, string) => string ?? "");

// each case runs Biome over the fixtures in a child; a loaded runner needs far more than the default 5 s
const BIOME_TIMEOUT_MS = 120_000;
const FIXTURE_PREFIX = "__boundary_fixture_";
const FOLDERS = [
  "apps/admin/src",
  "apps/catalog/src/server",
  "apps/web/scripts",
  "apps/web/src/catalog",
  "apps/web/src/lib",
  "apps/web/src/sales",
  "apps/web/src/server/queue",
  "apps/web/src/ui/charts",
  "apps/web/worker",
  "packages/billing/src",
  "packages/contracts/src",
  "packages/db/scripts",
  "packages/db/src",
  "packages/domain/src/events",
  "packages/http-security/src",
  "packages/observability/src",
  "packages/ui/src",
];

let root;

// The guard takes its root from its own location and Biome its config from the root, so both are copied to a
// throwaway repository: a case can weaken the config, and no fixture touches this tree.
beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), "polaris-boundaries-"));
  cpSync(
    path.join(repository, "scripts/verify-import-boundaries.mjs"),
    path.join(root, "scripts/verify-import-boundaries.mjs")
  );
  cpSync(
    path.join(repository, "scripts/biome-plugins"),
    path.join(root, "scripts/biome-plugins"),
    { recursive: true }
  );
  symlinkSync(
    path.join(repository, "node_modules"),
    path.join(root, "node_modules")
  );
  writeFileSync(path.join(root, ".gitignore"), "node_modules\n");
  for (const folder of FOLDERS) {
    mkdirSync(path.join(root, folder), { recursive: true });
  }
  execFileSync("git", ["init", "--quiet"], {
    cwd: root,
    env: gitEnvironment(),
  });
});

afterAll(() => {
  rmSync(root, { force: true, recursive: true });
});

function runGuard(change = () => undefined) {
  const copy = JSON.parse(config);
  change(copy);
  writeFileSync(path.join(root, "biome.jsonc"), JSON.stringify(copy, null, 2));
  return spawnSync(process.execPath, ["scripts/verify-import-boundaries.mjs"], {
    cwd: root,
    encoding: "utf8",
    env: gitEnvironment(),
  });
}

const override = (copy, include) =>
  copy.overrides.find((entry) => entry.includes.includes(include));
const imports = (copy, include) =>
  override(copy, include).linter.rules.style.noRestrictedImports;
const without = (list, ...items) => {
  for (const item of items) {
    const at = list.indexOf(item);
    if (at === -1) {
      throw new Error(`biome.jsonc no longer has ${item}: update this test`);
    }
    list.splice(at, 1);
  }
};
const consoleOverride = (copy) =>
  copy.overrides.find(
    (entry) =>
      entry.linter.rules.suspicious?.noConsole &&
      entry.includes.includes("packages/*/src/**")
  );
const domain = (copy) => imports(copy, "packages/domain/**");

// not the whole root: a recursive listing follows the `node_modules` link into hundreds of thousands of entries
const fixtureFiles = () =>
  ["apps", "packages"]
    .flatMap((tree) => readdirSync(path.join(root, tree), { recursive: true }))
    .filter((file) => path.basename(file).startsWith(FIXTURE_PREFIX));

const group = (copy, include, entry) => {
  const found = imports(copy, include).options.patterns.find((pattern) =>
    pattern.group.includes(entry)
  );
  if (!found) {
    throw new Error(`biome.jsonc no longer has ${entry}: update this test`);
  }
  return found;
};

describe("verify-import-boundaries over the real config", () => {
  it(
    "passes, clears what a crashed run left behind and leaves no fixture",
    () => {
      const stale = path.join(
        root,
        `packages/domain/src/${FIXTURE_PREFIX}stale.ts`
      );
      writeFileSync(stale, "export const stale = 1;\n");

      const result = runGuard();

      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(existsSync(stale)).toBe(false);
      expect(fixtureFiles()).toEqual([]);
    },
    BIOME_TIMEOUT_MS
  );
});

describe("a weakened config verify-import-boundaries has to reject", () => {
  it.each([
    [
      "a boundary that only warns",
      (copy) => {
        domain(copy).level = "warn";
      },
      "Biome did not reject",
    ],
    [
      "a boundary that rejects with another message",
      (copy) => {
        group(copy, "packages/domain/**", "hono").message = "Not here.";
      },
      "Biome did not reject",
    ],
    [
      "a domain that may import hono",
      (copy) => {
        const { group: entries } = group(copy, "packages/domain/**", "hono");
        without(entries, "hono", "hono/**");
      },
      'the forbidden "hono"',
    ],
    [
      "a web Worker that may use console",
      (copy) => {
        without(consoleOverride(copy).includes, "apps/web/worker/**");
      },
      'the forbidden "console.log"',
    ],
    [
      "a web Worker that may import evlog",
      (copy) => {
        without(
          override(copy, "packages/http-security/src/**").includes,
          "apps/web/worker/**"
        );
      },
      'the forbidden "evlog"',
    ],
    [
      "console rejected in a package that may use it",
      (copy) => {
        without(consoleOverride(copy).includes, "!packages/ui/**");
      },
      'Biome rejected "console.log"',
    ],
    [
      "the Admin without its one door to billing",
      (copy) => {
        without(
          group(copy, "apps/admin/src/**", "@polaris/billing").group,
          "!@polaris/billing/operator-commands"
        );
      },
      'Biome rejected "@polaris/billing/operator-commands"',
    ],
    [
      "a folder Biome does not lint",
      (copy) => {
        copy.files.includes.push("!apps/web/scripts");
      },
      "it was not linted",
    ],
  ])(
    "fails %s",
    (_, change, reason) => {
      const result = runGuard(change);

      expect(result.stderr).toContain(reason);
      expect(result.status).not.toBe(0);
      expect(fixtureFiles()).toEqual([]);
    },
    BIOME_TIMEOUT_MS
  );
});
