import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  ENVIRONMENTS,
  findBackupWorkflowProblems,
  REQUIRED_LINES,
} from "./verify-backup-workflow.mjs";

/** A job with the lines the check asks for, then `steps`. */
function job(env, steps = "") {
  const config = ENVIRONMENTS[env];
  return `  ${env}:
    if: vars.${config.enabled} == 'true' && github.ref == 'refs/heads/main' && (github.event_name == 'schedule' || inputs.environment == '${env}')
    environment: ${config.environment}
    concurrency:
      group: ${config.group}
    env:
      BACKUP_ENVIRONMENT: ${env}
      BACKUP_BUCKET: ${config.bucket}
      RECIPIENTS: ${config.recipients}
    steps:
${REQUIRED_LINES.join("\n")}
        run: gh issue create --label ${config.label}
${steps}`;
}

const workflow = ({
  staging = job("staging"),
  production = job("production"),
  permissions = "permissions: {}",
} = {}) =>
  `name: Backup
on:
  schedule:
    - cron: "22 6 * * *"
  workflow_dispatch:
${permissions}
jobs:
${staging}${production}`;

const DRIFT = "the steps of staging and production differ";
const drifts = (text) =>
  findBackupWorkflowProblems(text).filter((problem) =>
    problem.startsWith(DRIFT)
  );

const root = realpathSync(mkdtempSync(join(tmpdir(), "backup-workflow-")));
afterAll(() => rmSync(root, { force: true, recursive: true }));

/** Runs a copy of the script over a repository of the test, with `text` as its backup.yml. */
function runOver(name, text) {
  const script = join(root, name, "scripts", "verify-backup-workflow.mjs");
  mkdirSync(join(root, name, "scripts"), { recursive: true });
  mkdirSync(join(root, name, ".github", "workflows"), { recursive: true });
  cpSync(
    fileURLToPath(new URL("./verify-backup-workflow.mjs", import.meta.url)),
    script
  );
  writeFileSync(join(root, name, ".github", "workflows", "backup.yml"), text);
  return spawnSync(process.execPath, [script], { encoding: "utf8" });
}

describe("what the backup workflow check must not let through", () => {
  it("accepts the workflow these cases start from", () => {
    expect(findBackupWorkflowProblems(workflow())).toEqual([]);
  });

  it("compares the conditions of the steps", () => {
    const staging = job(
      "staging",
      "      - name: Dump\n        if: success()\n"
    );
    const production = job(
      "production",
      "      - name: Dump\n        if: false\n"
    );
    expect(drifts(workflow({ production, staging }))).toHaveLength(1);
  });

  it("compares every line that only mentions a bucket variable", () => {
    const staging = job("staging", "          COPY_BACKUP_BUCKET: one\n");
    const production = job("production", "          COPY_BACKUP_BUCKET: two\n");
    expect(drifts(workflow({ production, staging }))).toHaveLength(1);
  });

  it("sees a step that only the production job has", () => {
    const production = job("production", "      - run: echo extra\n");
    expect(drifts(workflow({ production }))).toHaveLength(1);
  });

  it("reads the upper case names of each environment as the same step", () => {
    const staging = job("staging", "          KEY: secrets.STAGING_KEY\n");
    const production = job(
      "production",
      "          KEY: secrets.PRODUCTION_KEY\n"
    );
    expect(
      findBackupWorkflowProblems(workflow({ production, staging }))
    ).toEqual([]);
  });

  it("refuses a production job that names staging in upper case", () => {
    const step = "          KEY: secrets.STAGING_KEY\n";
    expect(
      findBackupWorkflowProblems(
        workflow({
          production: job("production", step),
          staging: job("staging", step),
        })
      )
    ).toEqual(["production: names staging"]);
  });

  it("refuses an issue label that is not the backup one", () => {
    const step = "        run: gh issue edit --label other\n";
    expect(
      findBackupWorkflowProblems(
        workflow({
          production: job("production", step),
          staging: job("staging", step),
        })
      )
    ).toEqual([
      "staging: the issue label must be backup-staging everywhere, found backup-staging, other",
      "production: the issue label must be backup-production everywhere, found backup-production, other",
    ]);
  });

  it("refuses jobs without an issue label", () => {
    const without = (env) =>
      job(env).replace(` --label ${ENVIRONMENTS[env].label}`, "");
    expect(
      findBackupWorkflowProblems(
        workflow({
          production: without("production"),
          staging: without("staging"),
        })
      )
    ).toEqual([
      "staging: the issue label must be backup-staging everywhere, found none",
      "production: the issue label must be backup-production everywhere, found none",
    ]);
  });

  it("wants the empty permissions at the top level, not in a job", () => {
    const text = workflow({
      permissions: "permissions: write-all",
      production: job("production", "    permissions: {}\n"),
      staging: job("staging", "    permissions: {}\n"),
    });
    expect(findBackupWorkflowProblems(text)).toEqual([
      "the workflow must start with `permissions: {}`",
    ]);
  });
});

describe("the command of the backup workflow check", () => {
  it("fails on a single problem of .github/workflows/backup.yml", () => {
    const result = runOver(
      "one-problem",
      workflow({ permissions: "permissions: write-all" })
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("permissions: {}");
  });

  it("passes on a sound backup.yml", () => {
    const result = runOver("sound", workflow());
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("staging and production jobs agree");
  });
});
