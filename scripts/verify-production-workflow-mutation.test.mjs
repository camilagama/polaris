import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  findWorkflowProblems,
  productionWorkflowPath,
  readRepository,
} from "./verify-production-workflow.mjs";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const { markers, production, staging } = readRepository(root);

const CHECKOUT_PIN = /actions\/checkout@[0-9a-f]{40}/;

const problemsOf = (mutated) => findWorkflowProblems(mutated, staging, markers);

/** Replaces one occurrence, the first or the last, and fails when there is nothing to replace. */
function replaced(text, from, to, { last = false } = {}) {
  const at = last ? text.lastIndexOf(from) : text.indexOf(from);
  if (at < 0) {
    throw new Error(`"${from}" is not in the workflow`);
  }
  return text.slice(0, at) + to + text.slice(at + from.length);
}

describe("the order of the jobs", () => {
  it("refuses a deploy job declared before the build job, even though it needs it", () => {
    const build = production.indexOf("\n  build:\n");
    const deploy = production.indexOf("\n  deploy:\n");
    const swapped =
      production.slice(0, build) +
      production.slice(deploy).trimEnd() +
      "\n" +
      production.slice(build, deploy);
    expect(problemsOf(swapped)).toContain(
      "the order build:ui -> deploy is lost: job deploy must come after and need job build"
    );
  });
});

describe("a step of the sequence with two commands", () => {
  it("must start with set -euo pipefail", () => {
    const mutated = replaced(
      production,
      "run: node scripts/verify-production-build.mjs\n",
      "run: |\n          node scripts/verify-production-build.mjs\n          echo checked\n",
      { last: true }
    );
    expect(problemsOf(mutated)).toEqual([
      "job deploy: the step of the production build check must start with set -euo pipefail",
    ]);
  });
});

describe("the query of the CI run", () => {
  it("is read from the command, never from a commented copy of the full query above it", () => {
    const line = production
      .split("\n")
      .find((item) => item.includes("RUN_ID=$(gh api"));
    const weakened = line
      .replace("head_sha=$HEAD_SHA&", "")
      .replace("event=push&", "")
      .replace("branch=main&", "");
    const mutated = replaced(
      production,
      line,
      `          # ${line.trim()}\n${weakened}`
    );
    expect(problemsOf(mutated)).toEqual([
      "the CI run must be looked up for this commit (RUN_ID query lacks head_sha=$HEAD_SHA, event=push, branch=main)",
    ]);
  });
});

describe("drift from staging in something that appears more than once", () => {
  it("refuses a second use of an action pinned to another commit", () => {
    const [pin] = CHECKOUT_PIN.exec(production);
    expect(production.split(pin).length).toBeGreaterThan(2);
    const mutated = replaced(
      production,
      pin,
      `actions/checkout@${"0".repeat(40)}`,
      { last: true }
    );
    expect(problemsOf(mutated)).toEqual([
      "drift: actions/checkout is not pinned like the staging deploy",
    ]);
  });

  it("refuses a second copy of a shared step that runs something else", () => {
    const step =
      "      - name: No offline lab in the build\n        run: node scripts/verify-no-lab-in-build.mjs\n";
    const mutated = replaced(
      production,
      step,
      `${step}      - name: No offline lab in the build\n        run: echo skipped\n`
    );
    expect(problemsOf(mutated)).toContain(
      'drift: the step "No offline lab in the build" differs from the staging deploy'
    );
  });
});

describe("the command line", () => {
  const folders = [];

  afterEach(() => {
    for (const folder of folders.splice(0)) {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  /** A copy of what the script reads, with `workflow` as the production workflow. */
  function run(workflow) {
    const copy = mkdtempSync(path.join(tmpdir(), "production-workflow-"));
    folders.push(copy);
    const productionPath = productionWorkflowPath(root);
    for (const file of [
      "scripts/verify-production-workflow.mjs",
      "scripts/verify-staging-isolation.mjs",
      "scripts/lib/wrangler-config.mjs",
      "apps/web/wrangler.jsonc",
      "apps/catalog/wrangler.jsonc",
      "apps/admin/wrangler.jsonc",
      ".github/workflows/deploy-staging.yml",
      productionPath,
    ]) {
      cpSync(path.join(root, file), path.join(copy, file));
    }
    writeFileSync(path.join(copy, productionPath), workflow);
    return spawnSync("node", ["scripts/verify-production-workflow.mjs"], {
      cwd: copy,
      encoding: "utf8",
    });
  }

  it("exits 0 on the workflow of the repository", () => {
    const result = run(production);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("exits 1 when there is a single problem, and names it", () => {
    const result = run(
      replaced(
        production,
        "permissions: {}\n",
        "permissions: {}\n# pull_request_target\n"
      )
    );
    expect(result.stderr).toContain("Production workflow check failed (1):");
    expect(result.stderr).toContain("pull_request_target");
    expect(result.status).toBe(1);
  });
});
