import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { findProductionBuildProblems } from "./verify-production-build.mjs";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const APPS = ["web", "catalog", "admin"];
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const OTHER_ACCOUNT = "fedcba9876543210fedcba9876543210";
const CLOUDFLARE_ID = /^[0-9a-f]{32}$/;

// The wrangler module is left out on purpose: whoever imports it has to be listed in scripts/ci-changed.mjs.
const COMMENT = /("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const TRAILING_COMMA = /("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g;
const readConfig = (app) =>
  JSON.parse(
    readFileSync(path.join(root, "apps", app, "wrangler.jsonc"), "utf8")
      .replace(COMMENT, (_match, text) => text ?? "")
      .replace(TRAILING_COMMA, (_match, text) => text ?? "")
  );

// A Cloudflare id is 32 hex digits, and each name needs its own.
const cloudflareId = (name) =>
  createHash("sha256").update(name).digest("hex").slice(0, 32);

/** What the responsible writes at the go-live in place of each placeholder of production. */
function fill(value) {
  if (!value.includes("PLACEHOLDER")) {
    return value;
  }
  const name = value.replace("https://", "");
  if (name.endsWith("-account-id")) {
    return ACCOUNT;
  }
  if (name.includes("-hyperdrive-")) {
    return cloudflareId(name.split("-hyperdrive-")[1]);
  }
  if (name.endsWith("-access-audience")) {
    return "a".repeat(64);
  }
  if (name.endsWith(".cloudflareaccess.com")) {
    return "polaris-producao.cloudflareaccess.com";
  }
  return `https://${name.split("-production-")[1].replace("-origin", "")}.polaris.example`;
}

function filled(value) {
  if (Array.isArray(value)) {
    return value.map(filled);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, filled(item)])
    );
  }
  return typeof value === "string" ? fill(value) : value;
}

/** The three Workers with env.production filled in and the build Vite generates for the web and the catalog. */
function entries(change = (production) => production) {
  return APPS.map((app) => {
    const config = readConfig(app);
    config.env.production = filled(config.env.production);
    change(config.env.production, app);
    const built =
      app === "admin"
        ? undefined
        : {
            ...structuredClone(config.env.production),
            targetEnvironment: "production",
          };
    return { app, built, config };
  });
}

/** `change` edits env.production of one Worker, and so also what is built from it. */
const problemsWith = (target, change) =>
  findProductionBuildProblems(
    entries((production, app) => {
      if (app === target) {
        change(production);
      }
    })
  );

describe("the Hyperdrive ids that fill writes", () => {
  it("gives each name its own 32 hex digits", () => {
    const ids = ["tenant", "auth"].map((name) =>
      fill(`PLACEHOLDER-production-hyperdrive-${name}`)
    );
    for (const id of ids) {
      expect(id).toMatch(CLOUDFLARE_ID);
    }
    expect(ids[0]).not.toBe(ids[1]);
  });
});

describe("what counts as not filled in", () => {
  it("starts from a filled production with no problem", () => {
    expect(findProductionBuildProblems(entries(), ACCOUNT)).toEqual([]);
  });

  it("refuses a placeholder written in lower case", () => {
    expect(
      problemsWith("web", (production) => {
        production.vars.BETTER_AUTH_BASE_URL =
          "https://placeholder.polaris.example";
      })
    ).toContain(
      "web: built wrangler.json: vars.BETTER_AUTH_BASE_URL is still a placeholder"
    );
  });

  it.each([`x${ACCOUNT}`, `${ACCOUNT}0`])(
    "refuses the account id %s, which only contains a Cloudflare id",
    (account) => {
      expect(
        problemsWith("web", (production) => {
          production.account_id = account;
        })
      ).toContain(
        "web: built wrangler.json: account_id is not a Cloudflare account id"
      );
    }
  );

  it("refuses a Hyperdrive with no id", () => {
    expect(
      problemsWith("web", (production) => {
        production.hyperdrive[0] = { binding: "HYPERDRIVE" };
      })
    ).toContain(
      "web: built wrangler.json: Hyperdrive HYPERDRIVE is not a Cloudflare id"
    );
  });

  it("refuses a Worker with no name", () => {
    expect(
      problemsWith("admin", (production) => {
        production.name = undefined;
      })
    ).toContain("admin: env.production: name must be the production one");
  });

  it.each(["workers_dev", "preview_urls"])(
    "refuses %s left out, which is not the same as false",
    (key) => {
      expect(
        problemsWith("web", (production) => {
          production[key] = undefined;
        })
      ).toContain(
        "web: built wrangler.json: workers_dev and preview_urls must be false"
      );
    }
  );
});

describe("a resource of another environment", () => {
  it("refuses a bucket of local", () => {
    expect(
      problemsWith("web", (production) => {
        production.r2_buckets[0].bucket_name = "polaris-media-local";
      })
    ).toContain(
      "web: built wrangler.json: MEDIA_BUCKET uses polaris-media-local, a resource of another environment"
    );
  });

  it("refuses a queue of staging or local, produced, consumed or as dead letter", () => {
    const problems = problemsWith("admin", (production) => {
      production.queues = {
        consumers: [
          {
            dead_letter_queue: "polaris-dead-staging",
            queue: "polaris-mail-local",
          },
        ],
        producers: [{ binding: "JOBS", queue: "polaris-jobs-staging" }],
      };
    });
    for (const resource of [
      "JOBS uses polaris-jobs-staging",
      "consumer uses polaris-mail-local",
      "consumer uses polaris-dead-staging",
    ]) {
      expect(problems).toContain(
        `admin: env.production: ${resource}, a resource of another environment`
      );
    }
  });
});

describe("the build and the accounts", () => {
  it("refuses a build made without CLOUDFLARE_ENV, which names no environment", () => {
    const list = entries();
    list[0].built.targetEnvironment = undefined;
    expect(findProductionBuildProblems(list)).toEqual([
      "web: built wrangler.json does not target production",
    ]);
  });

  it("refuses one Worker of three in another account", () => {
    expect(
      problemsWith("admin", (production) => {
        production.account_id = OTHER_ACCOUNT;
      })
    ).toContain("the production Workers are not all in the same account");
  });
});

describe("the command line", () => {
  const folders = [];

  afterEach(() => {
    for (const folder of folders.splice(0)) {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  function write(file, value) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(value));
  }

  /** A copy of the script over the Workers of `list`, built where Vite leaves the build of each. */
  function run(list, account) {
    const copy = mkdtempSync(path.join(tmpdir(), "production-build-"));
    folders.push(copy);
    for (const file of [
      "scripts/verify-production-build.mjs",
      "scripts/verify-staging-isolation.mjs",
      "scripts/lib/wrangler-config.mjs",
    ]) {
      cpSync(path.join(root, file), path.join(copy, file));
    }
    for (const { app, built, config } of list) {
      const appDir = path.join(copy, "apps", app);
      write(path.join(appDir, "wrangler.jsonc"), config);
      if (built) {
        write(path.join(appDir, ".wrangler/deploy/config.json"), {
          configPath: "../../dist/wrangler.json",
        });
        write(path.join(appDir, "dist/wrangler.json"), built);
      }
    }
    return spawnSync("node", ["scripts/verify-production-build.mjs"], {
      cwd: copy,
      encoding: "utf8",
      env: { CLOUDFLARE_ACCOUNT_ID: account, PATH: process.env.PATH },
    });
  }

  it("exits 0 when everything is filled in, the account read with its line break", () => {
    const result = run(entries(), `${ACCOUNT}\n`);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("exits 1 on the single problem of an account other than CLOUDFLARE_ACCOUNT_ID", () => {
    const result = run(entries(), OTHER_ACCOUNT);
    expect(result.stderr).toContain("Production build check failed (1):");
    expect(result.stderr).toContain("is not CLOUDFLARE_ACCOUNT_ID");
    expect(result.status).toBe(1);
  });
});
