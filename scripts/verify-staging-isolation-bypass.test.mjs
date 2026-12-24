import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import {
  BILLING_BASE_URLS,
  findHyperdriveProblems,
  findIsolationProblems,
} from "./verify-staging-isolation.mjs";

const APPS = ["web", "catalog", "admin"];
const BINDINGS = {
  admin: ["ADMIN_HYPERDRIVE", "ADMIN_BILLING_HYPERDRIVE"],
  catalog: ["CATALOG_HYPERDRIVE"],
  web: ["HYPERDRIVE"],
};

const hex = (number, size = 32) => number.toString(16).padStart(size, "0");

function varsOf(app, environment) {
  const billing = {
    ...BILLING_BASE_URLS[environment],
    WOOVI_REFUND_ENABLED: "false",
  };
  const vars = { POLARIS_ENVIRONMENT: environment };
  if (app === "web") {
    return {
      ...vars,
      ...billing,
      AUTH_ABUSE_PROTECTION_ENABLED: "false",
      BILLING_SELF_SERVICE_ENABLED: "false",
      CLOSURE_NOTICE_EMAIL_ENABLED: "false",
      EMAIL_PASSWORD_AUTH_ENABLED: "false",
      MEDIA_THUMBS_ENABLED: "false",
    };
  }
  if (app === "admin") {
    const team = `polaris-${environment}.cloudflareaccess.com`;
    return {
      ...vars,
      ...billing,
      ACCESS_AUDIENCE: hex(environment === "staging" ? 1 : 2, 64),
      ACCESS_TEAM_DOMAIN: team,
    };
  }
  return vars;
}

function blockOf(app, environment, name) {
  const base = (APPS.indexOf(app) + 1) * 100;
  const offset = environment === "staging" ? 0 : 50;
  const suffix = environment === "staging" ? "-staging" : "";
  const block = {
    account_id: hex(environment === "staging" ? 1 : 2),
    hyperdrive: BINDINGS[app].map((binding, index) => ({
      binding,
      id: hex(base + offset + index),
    })),
    name,
    preview_urls: false,
    vars: varsOf(app, environment),
    workers_dev: false,
  };
  if (app === "web") {
    block.queues = {
      producers: [
        { binding: "QUEUE_CRITICAL", queue: `polaris-critical${suffix}` },
      ],
    };
  }
  return block;
}

/** Three small configs that pass the check, one per Worker. */
function configs() {
  return Object.fromEntries(
    APPS.map((app) => {
      const config = {
        env: {
          production: blockOf(app, "production", `polaris-${app}`),
          staging: blockOf(app, "staging", `polaris-${app}-staging`),
        },
        hyperdrive: BINDINGS[app].map((binding) => ({
          binding,
          id: "local-only",
        })),
        name: `polaris-${app}-local`,
        workers_dev: false,
      };
      if (app === "web") {
        config.assets = { run_worker_first: ["/webhooks/*"] };
        config.queues = {
          producers: [
            { binding: "QUEUE_CRITICAL", queue: "polaris-critical-local" },
          ],
        };
      }
      return [app, config];
    })
  );
}

function problemsAfter(change) {
  const byApp = configs();
  change(byApp);
  return findIsolationProblems(
    APPS.map((app) => ({ app, config: byApp[app] }))
  );
}

describe("what the staging isolation check must not let through", () => {
  it("accepts the configs these cases start from", () => {
    expect(problemsAfter(() => undefined)).toEqual([]);
  });

  it("refuses an account id and a Hyperdrive id longer than 32 hex", () => {
    const problems = problemsAfter(({ catalog }) => {
      const { staging } = catalog.env;
      staging.account_id = `${staging.account_id}0`;
      staging.hyperdrive[0].id = `x${staging.hyperdrive[0].id}`;
    });
    expect(problems).toEqual([
      "catalog: env.staging: account_id must be the 32-hex id of the staging account",
      "catalog: env.staging: Hyperdrive CATALOG_HYPERDRIVE must be a real 32-hex configuration id",
    ]);
  });

  it("refuses a queue that goes on after -staging", () => {
    const problems = problemsAfter(({ web }) => {
      web.env.staging.queues.producers[0].queue =
        "polaris-critical-staging-old";
    });
    expect(problems).toEqual([
      "web: env.staging: queue polaris-critical-staging-old must be polaris-<lane>-staging",
    ]);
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
      admin.env.staging.hyperdrive[1].id = web.env.staging.hyperdrive[0].id;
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

  const loginProblems = (host, user) =>
    findHyperdriveProblems(
      "web HYPERDRIVE",
      { caching: { disabled: true }, origin: { host, user } },
      host
    );

  it("refuses the pooler even when it is the expected database host", () => {
    expect(
      loginProblems("ep-x-pooler.example.test", "polaris_staging_runtime")
    ).toEqual([expect.stringContaining("pooler")]);
  });

  it("refuses a staging login that is an owner", () => {
    expect(loginProblems("db.example.test", "polaris_staging_owner")).toEqual([
      expect.stringContaining("never as the database owner"),
    ]);
  });
});

const root = realpathSync(mkdtempSync(join(tmpdir(), "staging-isolation-")));
afterAll(() => rmSync(root, { force: true, recursive: true }));

/** Runs `--remote` on a copy of the script over `byApp`; says whether wrangler was called. */
function runRemote(name, byApp) {
  const directory = join(root, name);
  mkdirSync(join(directory, "scripts", "lib"), { recursive: true });
  for (const file of [
    "verify-staging-isolation.mjs",
    "lib/wrangler-config.mjs",
  ]) {
    cpSync(
      fileURLToPath(new URL(`./${file}`, import.meta.url)),
      join(directory, "scripts", file)
    );
  }
  for (const app of APPS) {
    mkdirSync(join(directory, "apps", app), { recursive: true });
    writeFileSync(
      join(directory, "apps", app, "wrangler.jsonc"),
      JSON.stringify(byApp[app])
    );
  }
  // stands for wrangler: records that it was called and fails, so nothing leaves the machine
  const called = join(directory, "called");
  mkdirSync(join(directory, "bin"));
  writeFileSync(
    join(directory, "bin", "bunx"),
    `#!/bin/sh\n: > '${called}'\nexit 1\n`
  );
  chmodSync(join(directory, "bin", "bunx"), 0o755);

  const result = spawnSync(
    process.execPath,
    [join(directory, "scripts", "verify-staging-isolation.mjs"), "--remote"],
    {
      encoding: "utf8",
      env: { PATH: `${join(directory, "bin")}${delimiter}/usr/bin:/bin` },
    }
  );
  return { ...result, called: existsSync(called) };
}

describe("the command of the staging isolation check with --remote", () => {
  it("reads no Hyperdrive while the static check fails", () => {
    const byApp = configs();
    byApp.web.env.staging.preview_urls = true;
    const result = runRemote("static-failure", byApp);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("preview_urls must be false");
    expect(result.called).toBe(false);
  });

  it("reads the Hyperdrive configurations once the static check passes", () => {
    expect(runRemote("static-ok", configs()).called).toBe(true);
  });
});
