import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { parseJsonc, WORKERS } from "./lib/wrangler-config.mjs";
import {
  findHyperdriveProblems,
  findIsolationProblems,
} from "./verify-staging-isolation.mjs";

const readConfig = (app) =>
  parseJsonc(
    readFileSync(
      new URL(`../apps/${app}/wrangler.jsonc`, import.meta.url),
      "utf8"
    )
  );

/** The problems of the repository config after `change(configs)`, one config per app name. */
function problemsAfter(change) {
  const entries = WORKERS.map((app) => ({ app, config: readConfig(app) }));
  change(Object.fromEntries(entries.map((e) => [e.app, e.config])));
  return findIsolationProblems(entries);
}

const hyperdriveOf = (block, binding) =>
  block.hyperdrive.find((item) => item.binding === binding);

describe("what the staging isolation check must not let through", () => {
  it("refuses an account id and a Hyperdrive id longer than 32 hex", () => {
    const problems = problemsAfter(({ catalog }) => {
      const { staging } = catalog.env;
      staging.account_id = `${staging.account_id}0`;
      staging.hyperdrive[0].id = `x${staging.hyperdrive[0].id}`;
    });
    expect(problems).toContain(
      "catalog: env.staging: account_id must be the 32-hex id of the staging account"
    );
    expect(problems).toContain(
      "catalog: env.staging: Hyperdrive CATALOG_HYPERDRIVE must be a real 32-hex configuration id"
    );
  });

  it("refuses a queue that goes on after -staging", () => {
    const problems = problemsAfter(({ web }) => {
      web.env.staging.queues.producers[0].queue =
        "polaris-critical-staging-old";
    });
    expect(problems).toContain(
      "web: env.staging: queue polaris-critical-staging-old must be polaris-<lane>-staging"
    );
  });

  it("refuses an Access team domain with more than the team label", () => {
    const problems = problemsAfter(({ admin }) => {
      admin.env.staging.vars.ACCESS_TEAM_DOMAIN =
        "other.team.cloudflareaccess.com";
    });
    expect(problems).toEqual([
      "admin: env.staging: vars.ACCESS_TEAM_DOMAIN must be the <team>.cloudflareaccess.com of the staging Access team",
    ]);
  });

  it("refuses a `route` at the top level", () => {
    const problems = problemsAfter(({ web }) => {
      web.route = "example.com/*";
    });
    expect(problems).toEqual([
      "web: top level: routes belong to an environment, not to the top level",
    ]);
  });

  it("refuses staging that does not turn the previews off", () => {
    const problems = problemsAfter(({ web }) => {
      web.env.staging.preview_urls = undefined;
    });
    expect(problems).toEqual([
      "web: env.staging: preview_urls must be false (no Cloudflare Previews)",
    ]);
  });

  it("refuses a provider secret written as an empty variable", () => {
    const problems = problemsAfter(({ web }) => {
      web.env.staging.vars.ASAAS_API_KEY = "";
      web.env.production.vars.ASAAS_API_KEY = "";
    });
    expect(problems).toEqual([
      expect.stringContaining("web: env.production: vars.ASAAS_API_KEY"),
      expect.stringContaining("web: env.staging: vars.ASAAS_API_KEY"),
    ]);
  });

  it("refuses the Admin billing login on the configuration of a tenant role", () => {
    const problems = problemsAfter(({ web, admin }) => {
      hyperdriveOf(admin.env.staging, "ADMIN_BILLING_HYPERDRIVE").id =
        hyperdriveOf(web.env.staging, "HYPERDRIVE").id;
    });
    expect(problems).toEqual([
      "admin: env.staging Hyperdrive ADMIN_BILLING_HYPERDRIVE shares its id with web HYPERDRIVE",
    ]);
  });

  it("refuses a production Worker named -local", () => {
    const problems = problemsAfter(({ web }) => {
      web.env.production.name = "polaris-web-local";
    });
    expect(problems).toEqual([
      "web: env.production needs its own name, without -staging or -local",
    ]);
  });

  it("refuses the pooler even when it is the expected database host", () => {
    const host = "ep-x-pooler.sa-east-1.aws.neon.tech";
    const problems = findHyperdriveProblems(
      "web HYPERDRIVE",
      {
        caching: { disabled: true },
        origin: { host, user: "polaris_staging_runtime" },
      },
      host
    );
    expect(problems).toEqual([expect.stringContaining("pooler")]);
  });

  it("refuses a staging login that is an owner", () => {
    const problems = findHyperdriveProblems(
      "web HYPERDRIVE",
      {
        caching: { disabled: true },
        origin: { host: "db.example", user: "polaris_staging_owner" },
      },
      "db.example"
    );
    expect(problems).toEqual([
      expect.stringContaining("never as the database"),
    ]);
  });
});

const root = realpathSync(mkdtempSync(join(tmpdir(), "staging-isolation-")));
afterAll(() => rmSync(root, { force: true, recursive: true }));

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

describe("the command of the staging isolation check with --remote", () => {
  it("reads no Hyperdrive while the static check fails", () => {
    mkdirSync(join(root, "scripts", "lib"), { recursive: true });
    for (const file of [
      "verify-staging-isolation.mjs",
      "lib/wrangler-config.mjs",
    ]) {
      cpSync(here(`./${file}`), join(root, "scripts", file));
    }
    for (const app of WORKERS) {
      mkdirSync(join(root, "apps", app), { recursive: true });
      const config = readConfig(app);
      if (app === "web") {
        config.env.staging.preview_urls = true;
      }
      writeFileSync(
        join(root, "apps", app, "wrangler.jsonc"),
        JSON.stringify(config)
      );
    }
    // stands for wrangler: records that it was called and fails, so nothing leaves the machine
    const called = join(root, "called");
    mkdirSync(join(root, "bin"));
    writeFileSync(
      join(root, "bin", "bunx"),
      `#!/bin/sh\ntouch '${called}'\nexit 1\n`
    );
    chmodSync(join(root, "bin", "bunx"), 0o755);

    const result = spawnSync(
      process.execPath,
      [join(root, "scripts", "verify-staging-isolation.mjs"), "--remote"],
      {
        encoding: "utf8",
        env: { PATH: `${join(root, "bin")}${delimiter}${process.env.PATH}` },
      }
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("preview_urls must be false");
    expect(existsSync(called)).toBe(false);
  });
});
