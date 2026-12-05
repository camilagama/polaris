import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseJsonc, WORKERS } from "./lib/wrangler-config.mjs";
import {
  BILLING_BASE_URLS,
  findHyperdriveProblems,
  findIsolationProblems,
  PRODUCTION_DEFERRED_BINDINGS,
} from "./verify-staging-isolation.mjs";

const SITE_KEY = /^0x[A-Za-z0-9_-]+$/;
const ARAUTE_ADDRESS_END = /@araute\.app>?$/;

const readConfig = (app) =>
  parseJsonc(
    readFileSync(
      new URL(`../apps/${app}/wrangler.jsonc`, import.meta.url),
      "utf8"
    )
  );

/** The repository configs as they are: staging filled in with the ids of the real resources. */
const repositoryEntries = () =>
  WORKERS.map((app) => ({ app, config: readConfig(app) }));

const entryOf = (entries, app) => entries.find((entry) => entry.app === app);

describe("the staging isolation check", () => {
  it("passes on the repository config: no staging value is a placeholder", () => {
    expect(findIsolationProblems(repositoryEntries())).toEqual([]);
  });

  it("refuses a staging value that goes back to a placeholder", () => {
    const entries = repositoryEntries();
    entryOf(entries, "web").config.env.staging.account_id =
      "PLACEHOLDER-staging-account-id";
    entryOf(entries, "catalog").config.env.staging.hyperdrive[0].id =
      "PLACEHOLDER-staging-hyperdrive-catalog";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.staging: account_id is still a placeholder",
      "catalog: env.staging: hyperdrive[0].id is still a placeholder",
    ]);
  });

  it("refuses a top level that could deploy something", () => {
    const entries = repositoryEntries();
    const web = entryOf(entries, "web").config;
    web.name = "polaris-web";
    web.workers_dev = true;
    web.hyperdrive[0].id = "0123456789abcdef0123456789abcdef";
    web.r2_buckets[0].bucket_name = "polaris-media";
    expect(findIsolationProblems(entries)).toEqual([
      'web: top level: name "polaris-web" must end in -local (the top level is never deployed)',
      "web: top level: workers_dev must be false",
      "web: top level: Hyperdrive HYPERDRIVE must be local-only",
      "web: top level: bucket of MEDIA_BUCKET must end in -local",
    ]);
  });

  it("refuses a missing environment", () => {
    const entries = repositoryEntries();
    entryOf(entries, "catalog").config.env.production = undefined;
    expect(findIsolationProblems(entries)).toContain(
      "catalog: env.staging and env.production must both be declared"
    );
  });

  it("refuses a staging environment without the queue consumers or a variable production lacks", () => {
    const entries = repositoryEntries();
    const web = entryOf(entries, "web").config;
    web.env.staging.queues.consumers =
      web.env.staging.queues.consumers.slice(1);
    web.env.production.vars.CATALOG_ORIGIN = undefined;
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production lacks vars.CATALOG_ORIGIN, which env.staging sets",
      "web: env.staging lacks consumer:polaris-critical (bindings are not inherited)",
    ]);
  });

  it("refuses a staging environment that lacks a binding of the top level", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    staging.ratelimits = staging.ratelimits.slice(1);
    staging.images = undefined;
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.staging lacks ratelimit:AUTH_RATE_LIMITER (bindings are not inherited)",
      "web: env.staging lacks images:IMAGES (bindings are not inherited)",
    ]);
  });

  it("lets env.production leave out the outbox Hyperdrive until step 7 of the queues runbook, and nothing else", () => {
    const entries = repositoryEntries();
    const web = entryOf(entries, "web").config;
    expect(
      web.env.production.hyperdrive.map(({ binding }) => binding)
    ).not.toContain("OUTBOX_HYPERDRIVE");
    expect(PRODUCTION_DEFERRED_BINDINGS).toEqual([
      "web:hyperdrive:OUTBOX_HYPERDRIVE",
    ]);
    expect(findIsolationProblems(entries)).toEqual([]);

    web.env.production.hyperdrive = web.env.production.hyperdrive.filter(
      ({ binding }) => binding !== "BILLING_HYPERDRIVE"
    );
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production lacks hyperdrive:BILLING_HYPERDRIVE (bindings are not inherited)",
    ]);
  });

  it("still requires the outbox Hyperdrive in env.staging", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    staging.hyperdrive = staging.hyperdrive.filter(
      ({ binding }) => binding !== "OUTBOX_HYPERDRIVE"
    );
    expect(findIsolationProblems(entries)).toContain(
      "web: env.staging lacks hyperdrive:OUTBOX_HYPERDRIVE (bindings are not inherited)"
    );
  });

  it("refuses a staging Worker name that does not end in -staging", () => {
    const entries = repositoryEntries();
    entryOf(entries, "catalog").config.env.staging.name = "polaris-catalog";
    expect(findIsolationProblems(entries)).toEqual([
      'catalog: env.staging: name "polaris-catalog" must end in -staging, or the deploy would publish another Worker',
    ]);
  });

  it("refuses staging resources shared with production or with the top level", () => {
    const entries = repositoryEntries();
    const web = entryOf(entries, "web").config;
    web.env.production.hyperdrive[0].id = web.env.staging.hyperdrive[0].id;
    web.env.staging.ratelimits[0].namespace_id = "901016";
    web.env.production.account_id = web.env.staging.account_id;
    const problems = findIsolationProblems(entries);
    expect(problems).toContain(
      `web: env.staging hyperdrive "${web.env.staging.hyperdrive[0].id}" is also used by web env.production`
    );
    expect(problems).toContain(
      'web: env.staging namespaces "901016" is also used by web env.production'
    );
    expect(problems).toContain(
      `web: env.staging accounts "${web.env.staging.account_id}" is also used by web env.production`
    );
  });

  it("refuses a staging queue or bucket that does not say staging", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    staging.queues.producers[0].queue = "polaris-critical";
    staging.r2_buckets[0].bucket_name = "polaris-media";
    staging.r2_buckets[1].bucket_name = "polaris-media-staging";
    const problems = findIsolationProblems(entries);
    expect(problems).toContain(
      "web: env.staging: queue polaris-critical must be polaris-<lane>-staging"
    );
    expect(problems).toContain(
      "web: env.staging: bucket of MEDIA_BUCKET must be polaris-media-staging"
    );
    expect(problems).toContain(
      "web: env.staging: bucket of PLATFORM_ASSETS must be polaris-platform-assets-staging"
    );
  });

  it("refuses a binding kind staging does not use, a route and a non-staging URL", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    staging.services = [{ binding: "PROD", service: "polaris-web" }];
    staging.kv_namespaces = [{ binding: "KV", id: "x" }];
    staging.durable_objects = { bindings: [{ class_name: "X", name: "X" }] };
    staging.routes = [{ custom_domain: true, pattern: "app.example.com" }];
    staging.vars.BETTER_AUTH_BASE_URL = "https://app.example.com";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.staging: durable_objects is not used by staging",
      "web: env.staging: kv_namespaces is not used by staging",
      "web: env.staging: services is not used by staging",
      "web: env.staging: vars.BETTER_AUTH_BASE_URL must be exactly https://dash.araute.app",
      "web: env.staging: staging has no routes (the Custom Domains of the web, the catalog and the Admin are managed outside the config)",
    ]);
  });

  it("accepts only the staging web host, exactly, with workers.dev off", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    expect(staging.vars.BETTER_AUTH_BASE_URL).toBe("https://dash.araute.app");
    expect(staging.workers_dev).toBe(false);
    expect(findIsolationProblems(entries)).toEqual([]);
    for (const url of [
      "https://other.araute.app",
      "https://dash.araute.app.evil.example",
      "http://dash.araute.app",
      "https://dash.araute.app/",
      "https://dash.araute.app/path",
      "https://user:pw@dash.araute.app",
      "https://dash.araute.app:8443",
      "https://DASH.araute.app",
      "https://polaris-web-staging.polaris-pr11-gate.workers.dev",
    ]) {
      staging.vars.BETTER_AUTH_BASE_URL = url;
      expect(findIsolationProblems(entries), url).toEqual([
        "web: env.staging: vars.BETTER_AUTH_BASE_URL must be exactly https://dash.araute.app",
      ]);
    }
  });

  it("refuses workers.dev on for the staging web, since the origin check takes one origin", () => {
    const entries = repositoryEntries();
    entryOf(entries, "web").config.env.staging.workers_dev = true;
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.staging: workers_dev must be false (the origin check accepts only https://dash.araute.app)",
    ]);
  });

  it("accepts only the staging catalog host, exactly, with workers.dev off", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    expect(staging.vars.CATALOG_ORIGIN).toBe("https://catalogo.araute.app");
    expect(
      entryOf(entries, "catalog").config.env.staging.vars.CATALOG_ORIGIN
    ).toBe("https://catalogo.araute.app");
    expect(entryOf(entries, "catalog").config.env.staging.workers_dev).toBe(
      false
    );
    expect(findIsolationProblems(entries)).toEqual([]);
    for (const url of [
      "https://other.araute.app",
      "https://dash.araute.app",
      "https://catalogo.araute.app.evil.example",
      "http://catalogo.araute.app",
      "https://catalogo.araute.app/",
      "https://catalogo.araute.app/path",
      "https://user:pw@catalogo.araute.app",
      "https://catalogo.araute.app:8443",
      "https://CATALOGO.araute.app",
      "https://polaris-catalog-staging.polaris-pr11-gate.workers.dev",
      "https://polaris-catalog-staging.example.workers.dev/x",
    ]) {
      staging.vars.CATALOG_ORIGIN = url;
      expect(findIsolationProblems(entries), url).toEqual([
        "web: env.staging: vars.CATALOG_ORIGIN must be exactly https://catalogo.araute.app",
      ]);
    }
  });

  it("refuses the same wrong catalog origin in the catalog Worker itself", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "catalog").config.env;
    staging.vars.CATALOG_ORIGIN =
      "https://polaris-catalog-staging.polaris-pr11-gate.workers.dev";
    expect(findIsolationProblems(entries)).toEqual([
      "catalog: env.staging: vars.CATALOG_ORIGIN must be exactly https://catalogo.araute.app",
    ]);
  });

  it("refuses workers.dev on for the staging catalog, which is served only at its host", () => {
    const entries = repositoryEntries();
    entryOf(entries, "catalog").config.env.staging.workers_dev = true;
    expect(findIsolationProblems(entries)).toEqual([
      "catalog: env.staging: workers_dev must be false (the catalog is served only at https://catalogo.araute.app)",
    ]);
  });

  it("refuses a route in the staging catalog: its Custom Domain lives outside the config", () => {
    const entries = repositoryEntries();
    entryOf(entries, "catalog").config.env.staging.routes = [
      { custom_domain: true, pattern: "catalogo.araute.app" },
    ];
    expect(findIsolationProblems(entries)).toEqual([
      "catalog: env.staging: staging has no routes (the Custom Domains of the web, the catalog and the Admin are managed outside the config)",
    ]);
  });

  it("refuses a production host equal to the staging one", () => {
    const entries = repositoryEntries();
    const { production } = entryOf(entries, "web").config.env;
    production.vars.BETTER_AUTH_BASE_URL = "https://dash.araute.app";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production vars.BETTER_AUTH_BASE_URL must not use the host of staging",
    ]);
    production.vars.BETTER_AUTH_BASE_URL = "https://DASH.araute.app:444/x";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production vars.BETTER_AUTH_BASE_URL must not use the host of staging",
    ]);
    production.vars.BETTER_AUTH_BASE_URL = "https://dash.araute.app./";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production vars.BETTER_AUTH_BASE_URL must not use the host of staging",
    ]);
    production.vars.CATALOG_ORIGIN = "https://catalogo.araute.app";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production vars.BETTER_AUTH_BASE_URL must not use the host of staging",
      "web: env.production vars.CATALOG_ORIGIN must not use the host of staging",
    ]);
    production.vars.CATALOG_ORIGIN =
      "https://polaris-catalog-staging.polaris-pr11-gate.workers.dev";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production vars.BETTER_AUTH_BASE_URL must not use the host of staging",
      "web: env.production vars.CATALOG_ORIGIN must not use the host of staging",
    ]);
    // the fixed host of the other Worker is the host of staging too
    production.vars.BETTER_AUTH_BASE_URL = "https://catalogo.araute.app";
    production.vars.CATALOG_ORIGIN = "https://dash.araute.app";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production vars.BETTER_AUTH_BASE_URL must not use the host of staging",
      "web: env.production vars.CATALOG_ORIGIN must not use the host of staging",
    ]);
    production.vars.BETTER_AUTH_BASE_URL = "https://dash.araute.app";
    production.vars.CATALOG_ORIGIN = "https://CATALOGO.araute.app:444/x";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production vars.BETTER_AUTH_BASE_URL must not use the host of staging",
      "web: env.production vars.CATALOG_ORIGIN must not use the host of staging",
    ]);
    production.vars.BETTER_AUTH_BASE_URL = "https://app.example.com";
    production.vars.CATALOG_ORIGIN = "https://catalog.example.com";
    expect(findIsolationProblems(entries)).toEqual([]);
  });

  it("refuses the host of staging in any text variable of production, whatever its name", () => {
    const entries = repositoryEntries();
    const { production } = entryOf(entries, "web").config.env;
    production.vars.POLARIS_SITE_URL = "https://catalogo.araute.app/x";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production vars.POLARIS_SITE_URL must not use the host of staging",
    ]);
    production.vars.POLARIS_SITE_URL = "https://app.example.com";
    production.vars.OTHER_LINK = "dash.araute.app/path";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production vars.OTHER_LINK must not use the host of staging",
    ]);
    production.vars.OTHER_LINK =
      "https://polaris-web-staging.polaris-pr11-gate.workers.dev";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production vars.OTHER_LINK must not use the host of staging",
    ]);
  });

  it("finds the host of staging inside a longer text: a sender, a list, a sentence", () => {
    const entries = repositoryEntries();
    const { production } = entryOf(entries, "web").config.env;
    for (const value of [
      "Polaris <no-reply@dash.araute.app>",
      "https://app.example.com,https://CATALOGO.araute.app:8443/x",
      "see https://dash.araute.app./x for info",
      "dash.araute.app /*",
    ]) {
      production.vars.OTHER_LINK = value;
      expect(findIsolationProblems(entries), value).toEqual([
        "web: env.production vars.OTHER_LINK must not use the host of staging",
      ]);
    }
    production.vars.OTHER_LINK = "Polaris <no-reply@example.com>";
    expect(findIsolationProblems(entries)).toEqual([]);
  });

  it("refuses the host of staging in a route of production", () => {
    const entries = repositoryEntries();
    const { production } = entryOf(entries, "web").config.env;
    production.routes = [
      { custom_domain: true, pattern: "app.example.com" },
      { pattern: "dash.araute.app/*", zone_name: "araute.app" },
      "CATALOGO.araute.app./*",
    ];
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production routes[1] must not use or reach a host of staging",
      "web: env.production routes[2] must not use or reach a host of staging",
    ]);
    production.routes = undefined;
    production.route = "dash.araute.app/*";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production route must not use or reach a host of staging",
    ]);
    // a malformed list fails closed, and is not a crash
    production.route = undefined;
    production.routes = { pattern: "dash.araute.app/*" };
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production routes must be a list",
    ]);
  });

  it("refuses a wildcard route of production that reaches a host of staging", () => {
    const entries = repositoryEntries();
    const { production } = entryOf(entries, "web").config.env;
    for (const pattern of [
      "*.araute.app/*",
      "*/*",
      "*araute.app/*",
      "*.app/*",
      "*.AraUte.app./*",
      "*.workers.dev/*",
      "polaris-web-staging.*.workers.dev/*",
      "dash.araute.app*",
      "*.minhaconta.workers.dev/*",
      "https://*.araute.app/*",
      " *.araute.app/*",
      "dash.araute.app:8443/*",
      // with a port the text sweep misses a wildcard: only the host of the route can tell
      "*.araute.app:8443/*",
      "*araute.app:8443/*",
      "*.workers.dev:8443/*",
      "polaris-web-staging.*.workers.dev:8443/*",
      "https://*.araute.app:8443/*",
      "*.AraUte.app.:8443/*",
      "*:8443/*",
      "*.araute.app:*/*",
      "*.araute.app:8443",
      "*://*.araute.app/*",
    ]) {
      production.routes = [pattern];
      expect(findIsolationProblems(entries), pattern).toEqual([
        "web: env.production routes[0] must not use or reach a host of staging",
      ]);
    }
    production.routes = undefined;
    production.route = { pattern: "*.araute.app/*", zone_name: "araute.app" };
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production route must not use or reach a host of staging",
    ]);
  });

  it("fails closed on a route of production that is not a pattern", () => {
    const entries = repositoryEntries();
    const { production } = entryOf(entries, "web").config.env;
    production.route = ["dash.araute.app/*"];
    production.routes = [{ zone_name: "araute.app" }, 7];
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production route must be a pattern string or an object with a pattern string",
      "web: env.production routes[0] must be a pattern string or an object with a pattern string",
      "web: env.production routes[1] must be a pattern string or an object with a pattern string",
    ]);
    production.route = undefined;
    for (const routes of [null, "app.example.com/*", 7]) {
      production.routes = routes;
      expect(findIsolationProblems(entries)).toEqual([
        "web: env.production routes must be a list",
      ]);
    }
  });

  it("lets a route of production that cannot reach staging pass", () => {
    const entries = repositoryEntries();
    const { production } = entryOf(entries, "web").config.env;
    production.routes = [
      "*.example.com/*",
      "app.araute.app/*",
      { custom_domain: true, pattern: "loja.araute.app" },
      "*.dash.araute.app/*",
      "*.example.com:8443/*",
      "app.araute.app:8443/*",
      "*://app.araute.app/*",
    ];
    expect(findIsolationProblems(entries)).toEqual([]);
  });

  it("sweeps every string inside objects and lists in the variables of production", () => {
    const entries = repositoryEntries();
    const { production } = entryOf(entries, "web").config.env;
    production.vars.X = { url: "https://dash.araute.app" };
    production.vars.Y = ["https://catalogo.araute.app"];
    production.vars.W = { list: ["ok", "a\ndash.araute.app"] };
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production vars.X must not use the host of staging",
      "web: env.production vars.Y must not use the host of staging",
      "web: env.production vars.W must not use the host of staging",
    ]);
    production.vars.W = undefined;
    production.vars.X = { n: 1, on: true, url: "https://app.example.com" };
    production.vars.Y = ["https://app.example.com"];
    production.vars.Z = null;
    production.vars.B = false;
    expect(findIsolationProblems(entries)).toEqual([]);
  });

  it("lets production values that are not a staging host pass", () => {
    const entries = repositoryEntries();
    const { production } = entryOf(entries, "web").config.env;
    production.vars.FLAG = "true";
    production.vars.COUNT = "42";
    production.vars.SENDER = "Polaris <no-reply@example.com>";
    production.vars.NOT_TEXT = 7;
    production.vars.LOOKALIKE = "https://dash.araute.app.example.com/x";
    production.vars.SUBDOMAIN = "https://foo.dash.araute.app";
    production.routes = [{ custom_domain: true, pattern: "app.example.com" }];
    expect(findIsolationProblems(entries)).toEqual([]);
  });

  it("accepts the empty binding lists a generated wrangler.json writes", () => {
    const entries = repositoryEntries().map((entry) => ({
      ...entry,
      built: {
        ...entry.config.env.staging,
        assets: entry.config.assets,
        durable_objects: { bindings: [] },
        kv_namespaces: [],
        targetEnvironment: "staging",
      },
    }));
    expect(findIsolationProblems(entries)).toEqual([]);
  });

  it("refuses the switches of the database proof routes in any block, even off", () => {
    const entries = repositoryEntries().map((entry) => ({
      ...entry,
      built: {
        ...entry.config.env.staging,
        assets: entry.config.assets,
        targetEnvironment: "staging",
      },
    }));
    const web = entryOf(entries, "web").config;
    web.vars = { ...web.vars, DB_POC_ENABLED: "false" };
    web.env.staging.vars = {
      ...web.env.staging.vars,
      DB_RLS_POC_ENABLED: "false",
    };
    web.env.production.vars.DB_RLS_POC_ENABLED = "false";
    const catalog = entryOf(entries, "catalog");
    catalog.built = {
      ...catalog.built,
      vars: { ...catalog.built.vars, DB_POC_ENABLED: "true" },
    };
    expect(findIsolationProblems(entries)).toEqual([
      "web: top level: vars.DB_POC_ENABLED is a switch of a proof route that left the app; remove it",
      "web: env.staging: vars.DB_RLS_POC_ENABLED is a switch of a proof route that left the app; remove it",
      "web: env.production: vars.DB_RLS_POC_ENABLED is a switch of a proof route that left the app; remove it",
      "catalog: built wrangler.json: vars.DB_POC_ENABLED is a switch of a proof route that left the app; remove it",
    ]);
  });

  it("refuses the pepper of the password as a var in any block: it is a Worker secret of each environment", () => {
    const entries = repositoryEntries().map((entry) => ({
      ...entry,
      built: {
        ...entry.config.env.staging,
        assets: entry.config.assets,
        targetEnvironment: "staging",
      },
    }));
    expect(findIsolationProblems(entries)).toEqual([]);
    const web = entryOf(entries, "web");
    web.config.vars = { ...web.config.vars, AUTH_PASSWORD_PEPPER: "" };
    web.config.env.staging.vars.AUTH_PASSWORD_PEPPER = "planted";
    web.config.env.production.vars.AUTH_PASSWORD_PEPPER = "planted";
    web.built = {
      ...web.built,
      vars: { ...web.built.vars, AUTH_PASSWORD_PEPPER: "planted" },
    };
    expect(
      findIsolationProblems(entries).filter((problem) =>
        problem.includes("AUTH_PASSWORD_PEPPER")
      )
    ).toEqual([
      "web: top level: vars.AUTH_PASSWORD_PEPPER must not exist: it is a Worker secret of each environment (wrangler secret put AUTH_PASSWORD_PEPPER)",
      "web: env.staging: vars.AUTH_PASSWORD_PEPPER must not exist: it is a Worker secret of each environment (wrangler secret put AUTH_PASSWORD_PEPPER)",
      "web: env.production: vars.AUTH_PASSWORD_PEPPER must not exist: it is a Worker secret of each environment (wrangler secret put AUTH_PASSWORD_PEPPER)",
      "web: built wrangler.json: vars.AUTH_PASSWORD_PEPPER must not exist: it is a Worker secret of each environment (wrangler secret put AUTH_PASSWORD_PEPPER)",
    ]);
  });

  it("refuses two staging roles on the same Hyperdrive configuration", () => {
    const entries = repositoryEntries();
    const web = entryOf(entries, "web").config.env.staging;
    const catalog = entryOf(entries, "catalog").config.env.staging;
    catalog.hyperdrive[0].id = web.hyperdrive[0].id;
    expect(findIsolationProblems(entries)).toEqual([
      "catalog: env.staging Hyperdrive CATALOG_HYPERDRIVE shares its id with web HYPERDRIVE",
    ]);
  });

  it("refuses previews and a missing environment marker in staging", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    staging.preview_urls = true;
    staging.vars.POLARIS_ENVIRONMENT = "production";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.staging: preview_urls must be false (no Cloudflare Previews)",
      'web: env.staging: vars.POLARIS_ENVIRONMENT must be "staging"',
    ]);
  });

  it("accepts password sign-in in staging with the sender on araute.app", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    expect(staging.vars.EMAIL_PASSWORD_AUTH_ENABLED).toBe("true");
    for (const sender of [
      "Polaris (staging) <nao-responda@araute.app>",
      "nao-responda@araute.app",
      "Polaris <Nao-Responda@ARAUTE.APP>",
    ]) {
      staging.vars.AUTH_EMAIL_FROM = sender;
      expect(findIsolationProblems(entries)).toEqual([]);
    }
  });

  it("refuses password sign-in in staging with a sender outside araute.app", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    const problem =
      'web: env.staging: staging needs vars.AUTH_EMAIL_FROM on @araute.app (empty only while vars.EMAIL_PASSWORD_AUTH_ENABLED is not "true")';
    for (const sender of [
      "Polaris <nao-responda@example.com>",
      "nao-responda@evil-araute.app",
      "nao-responda@araute.app.evil.com",
      "nao-responda@dash.araute.app",
      "Polaris <nao-responda@araute.app.evil.com>",
      "evil@example.com <nao-responda@araute.app>",
      "Polaris <nao-responda@araute.app> <a@example.com>",
      "",
    ]) {
      staging.vars.AUTH_EMAIL_FROM = sender;
      expect(findIsolationProblems(entries), sender).toEqual([problem]);
    }
    staging.vars.AUTH_EMAIL_FROM = undefined;
    expect(findIsolationProblems(entries)).toEqual([problem]);
  });

  // Every variable of staging must exist in production too (another guard), so the test sets both.
  const setReplyTo = (entries, replyTo) => {
    const { staging, production } = entryOf(entries, "web").config.env;
    if (replyTo === undefined) {
      Reflect.deleteProperty(staging.vars, "AUTH_EMAIL_REPLY_TO");
      return;
    }
    staging.vars.AUTH_EMAIL_REPLY_TO = replyTo;
    production.vars.AUTH_EMAIL_REPLY_TO = "";
  };

  it("accepts the reply-to of staging absent, empty or on araute.app", () => {
    const entries = repositoryEntries();
    for (const replyTo of [
      undefined,
      "",
      "  ",
      "ajuda@araute.app",
      "Polaris <Ajuda@ARAUTE.APP>",
    ]) {
      setReplyTo(entries, replyTo);
      expect(findIsolationProblems(entries), String(replyTo)).toEqual([]);
    }
  });

  it("refuses a reply-to of staging outside araute.app", () => {
    const entries = repositoryEntries();
    const problem =
      "web: env.staging: staging needs vars.AUTH_EMAIL_REPLY_TO absent, empty or on @araute.app, whatever the flags";
    for (const replyTo of [
      "ajuda@example.com",
      "ajuda@evil-araute.app",
      "ajuda@araute.app.evil.com",
      "ajuda@dash.araute.app",
      "Polaris <ajuda@araute.app.evil.com>",
      "evil@example.com <ajuda@araute.app>",
      "Polaris <ajuda@araute.app> <a@example.com>",
    ]) {
      setReplyTo(entries, replyTo);
      expect(findIsolationProblems(entries), replyTo).toEqual([problem]);
    }
  });

  it("checks the sender and the reply-to whatever the flags say", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    const fromProblem =
      'web: env.staging: staging needs vars.AUTH_EMAIL_FROM on @araute.app (empty only while vars.EMAIL_PASSWORD_AUTH_ENABLED is not "true")';
    const replyToProblem =
      "web: env.staging: staging needs vars.AUTH_EMAIL_REPLY_TO absent, empty or on @araute.app, whatever the flags";
    for (const password of ["true", "false"]) {
      for (const notices of ["true", "false"]) {
        staging.vars.EMAIL_PASSWORD_AUTH_ENABLED = password;
        staging.vars.CLOSURE_NOTICE_EMAIL_ENABLED = notices;
        const label = `password ${password}, notices ${notices}`;
        staging.vars.AUTH_EMAIL_FROM = "Polaris <nao-responda@araute.app>";
        setReplyTo(entries, "ajuda@araute.app");
        expect(findIsolationProblems(entries), label).toEqual([]);
        staging.vars.AUTH_EMAIL_FROM = "Polaris <nao-responda@example.com>";
        expect(findIsolationProblems(entries), label).toEqual([fromProblem]);
        staging.vars.AUTH_EMAIL_FROM = "Polaris <nao-responda@araute.app>";
        setReplyTo(entries, "ajuda@example.com");
        expect(findIsolationProblems(entries), label).toEqual([replyToProblem]);
      }
    }
  });

  it("refuses the password off, the notices on and a sender of another domain", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    staging.vars.EMAIL_PASSWORD_AUTH_ENABLED = "false";
    staging.vars.CLOSURE_NOTICE_EMAIL_ENABLED = "true";
    staging.vars.AUTH_EMAIL_FROM = "Polaris <nao-responda@example.com>";
    expect(findIsolationProblems(entries)).toEqual([
      'web: env.staging: staging needs vars.AUTH_EMAIL_FROM on @araute.app (empty only while vars.EMAIL_PASSWORD_AUTH_ENABLED is not "true")',
    ]);
    staging.vars.AUTH_EMAIL_FROM = "Polaris <nao-responda@araute.app>";
    expect(findIsolationProblems(entries)).toEqual([]);
  });

  it("accepts an empty sender only while the password is off", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    staging.vars.AUTH_EMAIL_FROM = "";
    staging.vars.EMAIL_PASSWORD_AUTH_ENABLED = "false";
    expect(findIsolationProblems(entries)).toEqual([]);
    staging.vars.CLOSURE_NOTICE_EMAIL_ENABLED = "true";
    expect(findIsolationProblems(entries)).toEqual([]);
    staging.vars.EMAIL_PASSWORD_AUTH_ENABLED = "true";
    expect(findIsolationProblems(entries)).toEqual([
      'web: env.staging: staging needs vars.AUTH_EMAIL_FROM on @araute.app (empty only while vars.EMAIL_PASSWORD_AUTH_ENABLED is not "true")',
    ]);
  });

  const tipsProblem =
    'web: env.staging: staging needs vars.ACTIVATION_EMAIL_FROM on @araute.app (empty only while vars.ACTIVATION_EMAILS_ENABLED is not "true")';

  it("has the tips sender of the real config on araute.app with the series on", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    expect(staging.vars.ACTIVATION_EMAILS_ENABLED).toBe("true");
    expect(staging.vars.ACTIVATION_EMAIL_FROM).toMatch(ARAUTE_ADDRESS_END);
    expect(findIsolationProblems(entries)).toEqual([]);
  });

  it("refuses a tips sender of staging outside araute.app, whatever the series flag", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    for (const flag of ["true", "false"]) {
      staging.vars.ACTIVATION_EMAILS_ENABLED = flag;
      for (const sender of [
        "Polaris <dicas@example.com>",
        "dicas@evil-araute.app",
        "dicas@araute.app.evil.com",
        "dicas@dash.araute.app",
        "evil@example.com <dicas@araute.app>",
        "Polaris <dicas@araute.app> <a@example.com>",
      ]) {
        staging.vars.ACTIVATION_EMAIL_FROM = sender;
        expect(findIsolationProblems(entries), `${flag} ${sender}`).toEqual([
          tipsProblem,
        ]);
      }
    }
  });

  it("accepts the tips sender on araute.app, as a name and address or bare", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    for (const sender of [
      "Polaris (staging) <dicas@araute.app>",
      "dicas@araute.app",
      "Polaris <Dicas@ARAUTE.APP>",
    ]) {
      staging.vars.ACTIVATION_EMAIL_FROM = sender;
      expect(findIsolationProblems(entries), sender).toEqual([]);
    }
  });

  it("accepts an empty tips sender only while the series is not on", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    for (const empty of ["", "  ", undefined]) {
      staging.vars.ACTIVATION_EMAIL_FROM = empty;
      staging.vars.ACTIVATION_EMAILS_ENABLED = "false";
      expect(findIsolationProblems(entries), `off ${empty}`).toEqual([]);
      staging.vars.ACTIVATION_EMAILS_ENABLED = "true";
      expect(findIsolationProblems(entries), `on ${empty}`).toEqual([
        tipsProblem,
      ]);
    }
  });

  it("does not print the sender value in the tips problem", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    staging.vars.ACTIVATION_EMAIL_FROM = "Polaris <whsec_segredo@example.com>";
    const problems = findIsolationProblems(entries);
    expect(problems).toEqual([tipsProblem]);
    expect(problems.join("\n")).not.toContain("whsec_segredo");
  });

  it("accepts the closure notices flag in staging only as true or false", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    for (const value of ["true", "false"]) {
      staging.vars.CLOSURE_NOTICE_EMAIL_ENABLED = value;
      expect(findIsolationProblems(entries), value).toEqual([]);
    }
    for (const value of ["TRUE", "1", "yes", "", " true", undefined]) {
      staging.vars.CLOSURE_NOTICE_EMAIL_ENABLED = value;
      expect(findIsolationProblems(entries), String(value)).toEqual([
        'web: env.staging: vars.CLOSURE_NOTICE_EMAIL_ENABLED must be "true" or "false"',
      ]);
    }
  });

  it("has the closure notices on in staging only, off at the top level and in production", () => {
    const { config } = entryOf(repositoryEntries(), "web");
    expect(config.vars.CLOSURE_NOTICE_EMAIL_ENABLED).toBe("false");
    expect(config.env.staging.vars.CLOSURE_NOTICE_EMAIL_ENABLED).toBe("true");
    expect(config.env.production.vars.CLOSURE_NOTICE_EMAIL_ENABLED).toBe(
      "false"
    );
  });

  it("accepts staging with the password off and refuses a value that is neither true nor false", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    staging.vars.EMAIL_PASSWORD_AUTH_ENABLED = "false";
    expect(findIsolationProblems(entries)).toEqual([]);
    staging.vars.EMAIL_PASSWORD_AUTH_ENABLED = "yes";
    expect(findIsolationProblems(entries)).toEqual([
      'web: env.staging: vars.EMAIL_PASSWORD_AUTH_ENABLED must be "true" or "false"',
    ]);
  });

  it("accepts the protection against abuse on in staging, with the public key of the widget", () => {
    const { staging } = entryOf(repositoryEntries(), "web").config.env;
    expect(staging.vars.AUTH_ABUSE_PROTECTION_ENABLED).toBe("true");
    expect(staging.vars.TURNSTILE_SITE_KEY).toMatch(SITE_KEY);
    expect(findIsolationProblems(repositoryEntries())).toEqual([]);
  });

  it("refuses the protection on without the site key, and a flag that is neither true nor false", () => {
    const entries = repositoryEntries();
    const { staging } = entryOf(entries, "web").config.env;
    staging.vars.TURNSTILE_SITE_KEY = "  ";
    expect(findIsolationProblems(entries)).toEqual([
      'web: env.staging: vars.AUTH_ABUSE_PROTECTION_ENABLED "true" needs vars.TURNSTILE_SITE_KEY (the public key of the staging widget)',
    ]);
    staging.vars.AUTH_ABUSE_PROTECTION_ENABLED = "false";
    expect(findIsolationProblems(entries)).toEqual([]);
    staging.vars.AUTH_ABUSE_PROTECTION_ENABLED = "yes";
    expect(findIsolationProblems(entries)).toEqual([
      'web: env.staging: vars.AUTH_ABUSE_PROTECTION_ENABLED must be "true" or "false"',
    ]);
  });

  it("refuses the timing of every route in production, which is a staging measure", () => {
    const entries = repositoryEntries();
    const { production, staging } = entryOf(entries, "web").config.env;
    expect(staging.vars.ROUTE_TIMING_ALL).toBe("true");
    expect(production.vars.ROUTE_TIMING_ALL).toBe("false");
    production.vars.ROUTE_TIMING_ALL = "true";
    expect(findIsolationProblems(entries)).toEqual([
      'web: env.production vars.ROUTE_TIMING_ALL must not be "true" (the timing of every route is a staging measure, ADR 0094)',
    ]);
  });

  it("refuses the reports of errors of the browser on in production, before the item of the release checklist", () => {
    const entries = repositoryEntries();
    const { production } = entryOf(entries, "web").config.env;
    expect(production.vars.CLIENT_ERRORS_ENABLED).toBe("0");
    production.vars.CLIENT_ERRORS_ENABLED = "1";
    expect(findIsolationProblems(entries)).toEqual([
      'web: env.production vars.CLIENT_ERRORS_ENABLED must not be "1" (the reports of errors of the browser stay off in production until the item of the release checklist, ADR 0098)',
    ]);
  });

  it.each(["web", "catalog"])(
    "refuses the release header on in the production of %s, and keeps it on in staging",
    (app) => {
      const entries = repositoryEntries();
      const { production, staging } = entryOf(entries, app).config.env;
      expect(staging.vars.RELEASE_HEADER_ENABLED).toBe("true");
      expect(production.vars.RELEASE_HEADER_ENABLED).toBe("false");
      production.vars.RELEASE_HEADER_ENABLED = "true";
      expect(findIsolationProblems(entries)).toEqual([
        `${app}: env.production vars.RELEASE_HEADER_ENABLED must not be "true" (the release header is on in staging only until the item 8 of the release checklist, ADR 0098)`,
      ]);
    }
  );

  it("refuses production using the widget key of staging", () => {
    const entries = repositoryEntries();
    const { production, staging } = entryOf(entries, "web").config.env;
    production.vars.TURNSTILE_SITE_KEY = staging.vars.TURNSTILE_SITE_KEY;
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production vars.TURNSTILE_SITE_KEY must not be the widget key of staging",
    ]);
  });

  it.each([
    "1x00000000000000000000AA",
    "2x00000000000000000000AB",
    "3x00000000000000000000FF",
  ])("refuses the Cloudflare test key %s as the staging site key", (key) => {
    const entries = repositoryEntries();
    entryOf(entries, "web").config.env.staging.vars.TURNSTILE_SITE_KEY = key;
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.staging: vars.TURNSTILE_SITE_KEY is a Cloudflare test key (prefix 1x, 2x or 3x); use the key of the real widget",
    ]);
  });

  it.each([
    "1x00000000000000000000AA",
    "2x00000000000000000000AB",
    "3x00000000000000000000FF",
  ])("refuses the Cloudflare test key %s as the production site key", (key) => {
    const entries = repositoryEntries();
    entryOf(entries, "web").config.env.production.vars.TURNSTILE_SITE_KEY = key;
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production vars.TURNSTILE_SITE_KEY is a Cloudflare test key (prefix 1x, 2x or 3x); use the key of the real widget",
    ]);
  });

  describe("the Admin of staging, exposed only behind Access", () => {
    const adminOf = (entries) => entryOf(entries, "admin").config.env;
    const ROUTE =
      "admin: env.staging: staging has no routes (the Custom Domains of the web, the catalog and the Admin are managed outside the config)";

    it("passes on the repository config: no route, the staging team and audience, its own Hyperdrive", () => {
      expect(findIsolationProblems(repositoryEntries())).toEqual([]);
      const { staging } = adminOf(repositoryEntries());
      expect(staging.routes).toBeUndefined();
      expect(staging.route).toBeUndefined();
      expect(staging.workers_dev).toBe(false);
      expect(staging.preview_urls).toBe(false);
    });

    it("refuses workers.dev or previews on", () => {
      const entries = repositoryEntries();
      const { staging } = adminOf(entries);
      staging.workers_dev = true;
      staging.preview_urls = true;
      expect(findIsolationProblems(entries)).toEqual([
        "admin: env.staging: preview_urls must be false (no Cloudflare Previews)",
        "admin: env.staging: workers_dev must be false (the Admin is reached only through Access at admin.araute.app)",
      ]);
    });

    it("refuses an Admin without Access", () => {
      const entries = repositoryEntries();
      const { staging } = adminOf(entries);
      staging.vars.ACCESS_TEAM_DOMAIN = undefined;
      staging.vars.ACCESS_AUDIENCE = undefined;
      expect(findIsolationProblems(entries)).toEqual([
        "admin: env.staging: vars.ACCESS_TEAM_DOMAIN must be the <team>.cloudflareaccess.com of the staging Access team",
        "admin: env.staging: vars.ACCESS_AUDIENCE must be the 64-hex audience tag of the staging Access application",
      ]);
    });

    it.each([
      ["polaris-staging.example.com", "aud"],
      ["polaris-staging.cloudflareaccess.com.example.com", "8E08"],
      ["https://polaris-staging.cloudflareaccess.com", "0".repeat(63)],
      [".cloudflareaccess.com", `${"a".repeat(64)} `],
    ])("refuses the team %s and the audience %s", (team, audience) => {
      const entries = repositoryEntries();
      const { staging } = adminOf(entries);
      staging.vars.ACCESS_TEAM_DOMAIN = team;
      staging.vars.ACCESS_AUDIENCE = audience;
      expect(findIsolationProblems(entries)).toEqual([
        "admin: env.staging: vars.ACCESS_TEAM_DOMAIN must be the <team>.cloudflareaccess.com of the staging Access team",
        "admin: env.staging: vars.ACCESS_AUDIENCE must be the 64-hex audience tag of the staging Access application",
      ]);
    });

    it("refuses the Access team and audience of production", () => {
      const entries = repositoryEntries();
      const { production, staging } = adminOf(entries);
      production.vars.ACCESS_TEAM_DOMAIN = staging.vars.ACCESS_TEAM_DOMAIN;
      production.vars.ACCESS_AUDIENCE = staging.vars.ACCESS_AUDIENCE;
      expect(findIsolationProblems(entries)).toEqual([
        "admin: env.staging: vars.ACCESS_TEAM_DOMAIN must not be the Access team of production",
        "admin: env.staging: vars.ACCESS_AUDIENCE must not be the audience of production",
      ]);
    });

    it.each([
      [
        "the Custom Domain of its own host",
        (staging) => {
          staging.routes = [
            { custom_domain: true, pattern: "admin.araute.app" },
          ];
        },
      ],
      [
        "a Custom Domain at another host",
        (staging) => {
          staging.routes = [
            { custom_domain: true, pattern: "admin.example.com" },
          ];
        },
      ],
      [
        "a zone route",
        (staging) => {
          staging.routes = [
            { pattern: "admin.araute.app/*", zone_name: "araute.app" },
          ];
        },
      ],
      [
        "a wildcard",
        (staging) => {
          staging.routes = [{ custom_domain: true, pattern: "*.araute.app" }];
        },
      ],
      [
        "a bare string route",
        (staging) => {
          staging.routes = ["admin.araute.app"];
        },
      ],
      [
        "a `route`",
        (staging) => {
          staging.route = "admin.araute.app/*";
        },
      ],
    ])("refuses %s", (_label, change) => {
      const entries = repositoryEntries();
      change(adminOf(entries).staging);
      expect(findIsolationProblems(entries)).toEqual([ROUTE]);
    });

    it("refuses an Admin without its database binding", () => {
      const entries = repositoryEntries();
      const { staging } = adminOf(entries);
      staging.hyperdrive = staging.hyperdrive.filter(
        (item) => item.binding !== "ADMIN_HYPERDRIVE"
      );
      expect(findIsolationProblems(entries)).toEqual([
        "admin: env.staging lacks hyperdrive:ADMIN_HYPERDRIVE (bindings are not inherited)",
        "admin: env.staging: the Admin needs ADMIN_HYPERDRIVE in staging",
      ]);
    });

    it("refuses an ADMIN_HYPERDRIVE shared with the web, with the billing configuration or with production", () => {
      const share = (target) => {
        const entries = repositoryEntries();
        const admin = adminOf(entries).staging.hyperdrive.find(
          (item) => item.binding === "ADMIN_HYPERDRIVE"
        );
        admin.id = target(entries);
        return findIsolationProblems(entries);
      };
      const webId = (binding) => (entries) =>
        entryOf(entries, "web").config.env.staging.hyperdrive.find(
          (item) => item.binding === binding
        ).id;
      expect(share(webId("HYPERDRIVE"))).toEqual([
        "admin: env.staging Hyperdrive ADMIN_HYPERDRIVE shares its id with web HYPERDRIVE",
      ]);
      expect(share(webId("BILLING_HYPERDRIVE"))).toEqual([
        "admin: env.staging Hyperdrive ADMIN_HYPERDRIVE shares its id with web BILLING_HYPERDRIVE",
      ]);
      const production = "0123456789abcdef0123456789abcdef";
      expect(
        share((entries) => {
          adminOf(entries).production.hyperdrive[0].id = production;
          return production;
        })
      ).toEqual([
        'admin: env.staging hyperdrive "0123456789abcdef0123456789abcdef" is also used by admin env.production',
      ]);
    });

    it("requires the sandboxes of the providers in the Admin of staging, and the production hosts in production", () => {
      const entries = repositoryEntries();
      const { production, staging } = adminOf(entries);
      staging.vars.ASAAS_BASE_URL = "https://api.asaas.com/v3";
      staging.vars.WOOVI_BASE_URL = undefined;
      staging.vars.WOOVI_REFUND_ENABLED = "yes";
      production.vars.ASAAS_BASE_URL = "https://api-sandbox.asaas.com/v3";
      expect(findIsolationProblems(entries)).toEqual([
        "admin: env.production: vars.ASAAS_BASE_URL must be exactly https://api.asaas.com/v3 (the production host of the provider)",
        "admin: env.production: vars.ASAAS_BASE_URL must not name a sandbox host of Asaas or Woovi",
        "admin: env.staging: vars.ASAAS_BASE_URL must be exactly https://api-sandbox.asaas.com/v3 (the sandbox of the provider)",
        "admin: env.staging: vars.WOOVI_BASE_URL must be exactly https://api.woovi-sandbox.com (the sandbox of the provider)",
        'admin: env.staging: vars.WOOVI_REFUND_ENABLED must be "true" or "false"',
        "admin: env.staging: vars.ASAAS_BASE_URL must not name the production API of Asaas or Woovi",
      ]);
    });

    it("refuses a setting of the webhooks in the Admin, and a provider's secret written as a variable anywhere", () => {
      const entries = repositoryEntries();
      const { staging } = adminOf(entries);
      staging.vars.ASAAS_WEBHOOK_TOKEN = "token";
      staging.vars.WOOVI_WEBHOOK_PUBLIC_KEYS = "key";
      staging.vars.ASAAS_API_KEY = "$aact_hmlg_key";
      entryOf(entries, "web").config.env.production.vars.WOOVI_APP_ID = "app";
      entryOf(entries, "admin").config.vars = {
        ASAAS_API_KEY: "$aact_hmlg_key",
      };
      expect(findIsolationProblems(entries)).toEqual([
        "web: env.production: vars.WOOVI_APP_ID is a secret of the Worker (wrangler secret put, per environment), never a variable",
        "admin: top level: vars.ASAAS_API_KEY is a secret of the Worker (wrangler secret put, per environment), never a variable",
        "admin: env.production lacks vars.ASAAS_WEBHOOK_TOKEN, which env.staging sets",
        "admin: env.production lacks vars.WOOVI_WEBHOOK_PUBLIC_KEYS, which env.staging sets",
        "admin: env.production lacks vars.ASAAS_API_KEY, which env.staging sets",
        "admin: env.staging: vars.ASAAS_WEBHOOK_TOKEN belongs to the webhooks of the web; the Admin never receives a provider's call",
        "admin: env.staging: vars.WOOVI_WEBHOOK_PUBLIC_KEYS belongs to the webhooks of the web; the Admin never receives a provider's call",
        "admin: env.staging: vars.ASAAS_API_KEY is a secret of the Worker (wrangler secret put, per environment), never a variable",
        "admin: env.staging: vars.ASAAS_WEBHOOK_TOKEN is a secret of the Worker (wrangler secret put, per environment), never a variable",
      ]);
    });

    it("refuses a production route or variable that reaches the Admin of staging", () => {
      const entries = repositoryEntries();
      const { production } = adminOf(entries);
      production.routes = [
        { custom_domain: true, pattern: "admin.araute.app" },
        "*.araute.app/*",
      ];
      production.vars.ADMIN_ORIGIN = "https://admin.araute.app";
      expect(findIsolationProblems(entries)).toEqual([
        "admin: env.production vars.ADMIN_ORIGIN must not use the host of staging",
        "admin: env.production routes[0] must not use or reach a host of staging",
        "admin: env.production routes[1] must not use or reach a host of staging",
      ]);
    });
  });

  describe("on the built wrangler.json", () => {
    const built = (config) => ({
      ...config.env.staging,
      assets: config.assets,
      targetEnvironment: "staging",
    });

    it("passes when the build resolved env.staging", () => {
      const entries = repositoryEntries().map((entry) => ({
        ...entry,
        built: built(entry.config),
      }));
      expect(findIsolationProblems(entries)).toEqual([]);
    });

    it("refuses a missing build, a build of another environment or bindings that differ", () => {
      const entries = repositoryEntries().map((entry) => ({
        ...entry,
        built: built(entry.config),
      }));
      entryOf(entries, "web").built = null;
      const catalog = entryOf(entries, "catalog");
      catalog.built = {
        ...catalog.built,
        name: "polaris-catalog",
        r2_buckets: [{ binding: "MEDIA_BUCKET", bucket_name: "other-staging" }],
        targetEnvironment: "production",
      };
      expect(findIsolationProblems(entries)).toEqual([
        "web: no staging build found (run the build with CLOUDFLARE_ENV=staging first)",
        'catalog: built wrangler.json: name "polaris-catalog" must end in -staging, or the deploy would publish another Worker',
        "catalog: built wrangler.json: bucket of MEDIA_BUCKET must be polaris-media-staging",
        'catalog: built wrangler.json targets "production", not staging',
        "catalog: built wrangler.json bindings differ from env.staging",
      ]);
    });
  });
});

describe("the paths the Worker answers reach it before the assets handler", () => {
  const withBuilt = () =>
    repositoryEntries().map((entry) => ({
      ...entry,
      built: {
        ...entry.config.env.staging,
        assets: entry.config.assets,
        targetEnvironment: "staging",
      },
    }));

  it("refuses a top level without /webhooks/*", () => {
    const entries = withBuilt();
    const web = entryOf(entries, "web");
    web.config.assets = {
      ...web.config.assets,
      run_worker_first: ["/health", "/ready", "/rpc/*", "/api/*", "/assets/*"],
    };
    expect(findIsolationProblems(entries)).toEqual([
      'web: top level: assets.run_worker_first must list "/webhooks/*" (the assets handler would answer it and the Worker would never see the delivery)',
    ]);
  });

  it("refuses an environment that repeats the block without it", () => {
    const entries = withBuilt();
    entryOf(entries, "web").config.env.production.assets = {
      run_worker_first: ["/health", "/api/*"],
    };
    expect(findIsolationProblems(entries)).toEqual([
      'web: env.production: assets.run_worker_first must list "/webhooks/*" (the assets handler would answer it and the Worker would never see the delivery)',
    ]);
  });

  it("refuses a built wrangler.json that lost it (run_worker_first as true or absent)", () => {
    const entries = withBuilt();
    const web = entryOf(entries, "web");
    web.built = { ...web.built, assets: { run_worker_first: true } };
    expect(findIsolationProblems(entries)).toEqual([
      'web: built wrangler.json: assets.run_worker_first must list "/webhooks/*" (the assets handler would answer it and the Worker would never see the delivery)',
    ]);
    web.built = { ...web.built, assets: {} };
    expect(findIsolationProblems(entries)).toHaveLength(1);
  });

  it("leaves the other Workers alone (they serve no assets)", () => {
    expect(findIsolationProblems(withBuilt())).toEqual([]);
  });
});

describe("billing in staging, against the sandboxes only", () => {
  const webOf = (entries) => entryOf(entries, "web").config;
  const STAGING = "web: env.staging";
  const PRODUCTION = "web: env.production";

  it("has billing on in staging with the sandbox URLs, and off in production with the production URLs", () => {
    const { staging, production } = readConfig("web").env;
    expect(staging.vars).toMatchObject({
      ...BILLING_BASE_URLS.staging,
      BILLING_SELF_SERVICE_ENABLED: "true",
    });
    expect(staging.vars.WOOVI_WEBHOOK_PUBLIC_KEYS).not.toBe("");
    expect(production.vars).toMatchObject({
      ...BILLING_BASE_URLS.production,
      BILLING_SELF_SERVICE_ENABLED: "false",
      WOOVI_REFUND_ENABLED: "false",
    });
  });

  it("pins the Woovi sandbox webhook key in staging, not the production one", () => {
    const key = readConfig("web").env.staging.vars.WOOVI_WEBHOOK_PUBLIC_KEYS;
    const identifier = createHash("sha256")
      .update(Buffer.from(key, "base64"))
      .digest("hex");
    expect(identifier).toBe(
      "7c8efa31466209cf247d23f6198a61643b8c322a0d80ea6d0a7a54073b2d6e91"
    );
    expect(identifier).not.toBe(
      "9dce618794f8986c603915a51b7029126c260e5cfdb2aa47e131d837fd62311c"
    );
  });

  it("refuses a production base URL of a provider in staging", () => {
    const entries = repositoryEntries();
    const { vars } = webOf(entries).env.staging;
    vars.ASAAS_BASE_URL = "https://api.asaas.com/v3";
    vars.WOOVI_BASE_URL = "https://api.woovi.com";
    expect(findIsolationProblems(entries)).toEqual([
      `${STAGING}: vars.ASAAS_BASE_URL must be exactly https://api-sandbox.asaas.com/v3 (the sandbox of the provider)`,
      `${STAGING}: vars.WOOVI_BASE_URL must be exactly https://api.woovi-sandbox.com (the sandbox of the provider)`,
      `${STAGING}: vars.ASAAS_BASE_URL must not name the production API of Asaas or Woovi (staging bills against the sandbox only)`,
      `${STAGING}: vars.WOOVI_BASE_URL must not name the production API of Asaas or Woovi (staging bills against the sandbox only)`,
    ]);
  });

  it("compares the sandbox URLs exactly: absent, http, a trailing slash or another path is refused", () => {
    for (const [variable, value] of [
      ["ASAAS_BASE_URL", undefined],
      ["ASAAS_BASE_URL", "http://api-sandbox.asaas.com/v3"],
      ["ASAAS_BASE_URL", "https://api-sandbox.asaas.com/v3/"],
      ["WOOVI_BASE_URL", "https://api.woovi-sandbox.com/api/v1"],
      ["WOOVI_BASE_URL", "https://API.woovi-sandbox.com"],
    ]) {
      const entries = repositoryEntries();
      webOf(entries).env.staging.vars[variable] = value;
      expect(findIsolationProblems(entries)).toEqual([
        `${STAGING}: vars.${variable} must be exactly ${BILLING_BASE_URLS.staging[variable]} (the sandbox of the provider)`,
      ]);
    }
  });

  it("refuses the production API of a provider in any staging variable, whatever its name", () => {
    for (const value of [
      "https://api.asaas.com/v3",
      "api.woovi.com",
      "veja https://API.WOOVI.COM./api/v1 antes",
      "https://api.asaas.com:443/v3",
      "https%3A%2F%2Fapi.asaas.com%2Fv3",
      "https://www.asaas.com/api/v3",
      "https://api.openpix.com.br/api/v1",
    ]) {
      const entries = repositoryEntries();
      const web = webOf(entries);
      web.env.staging.vars.OUTRA = value;
      web.env.production.vars.OUTRA = "";
      expect(findIsolationProblems(entries)).toEqual([
        `${STAGING}: vars.OUTRA must not name the production API of Asaas or Woovi (staging bills against the sandbox only)`,
      ]);
    }
  });

  it("does not take a sandbox host or a longer name for the production API", () => {
    for (const value of [
      "https://api-sandbox.asaas.com/v3",
      "https://sandbox.asaas.com/i/abc",
      "https://api.asaas.com.example.org",
      "https://xapi.woovi.com",
      "100% sandbox",
    ]) {
      const entries = repositoryEntries();
      const web = webOf(entries);
      web.env.staging.vars.OUTRA = value;
      web.env.production.vars.OUTRA = "";
      expect(findIsolationProblems(entries)).toEqual([]);
    }
  });

  it("refuses a flag of billing in staging that is neither true nor false", () => {
    const entries = repositoryEntries();
    const { vars } = webOf(entries).env.staging;
    vars.BILLING_SELF_SERVICE_ENABLED = "1";
    vars.WOOVI_REFUND_ENABLED = undefined;
    expect(findIsolationProblems(entries)).toEqual([
      `${STAGING}: vars.BILLING_SELF_SERVICE_ENABLED must be "true" or "false"`,
      `${STAGING}: vars.WOOVI_REFUND_ENABLED must be "true" or "false"`,
    ]);
  });

  it("refuses the thumbnails flag of staging when it is neither true nor false", () => {
    const entries = repositoryEntries();
    webOf(entries).env.staging.vars.MEDIA_THUMBS_ENABLED = "True";
    expect(findIsolationProblems(entries)).toEqual([
      `${STAGING}: vars.MEDIA_THUMBS_ENABLED must be "true" or "false"`,
    ]);
  });

  it("wants the support box of staging, one bare address on araute.app, while billing is on", () => {
    const refused = `${STAGING}: vars.BILLING_SUPPORT_EMAIL must be one bare address on @araute.app (it is the reply-to of the billing e-mails)`;
    for (const [value, expected] of [
      [
        "",
        [
          `${STAGING}: vars.BILLING_SELF_SERVICE_ENABLED "true" needs vars.BILLING_SUPPORT_EMAIL (without it the billing e-mails are skipped)`,
        ],
      ],
      ["alguem@gmail.com", [refused]],
      ["suporte@araute.app, outro@araute.app", [refused]],
      ["Suporte <suporte@araute.app>", [refused]],
      ["suporte@dash.araute.app", [refused]],
      ["suporte@araute.app.example.com", [refused]],
      [" suporte@araute.app ", []],
    ]) {
      const entries = repositoryEntries();
      webOf(entries).env.staging.vars.BILLING_SUPPORT_EMAIL = value;
      expect(findIsolationProblems(entries)).toEqual(expected);
    }
  });

  it("accepts billing off in staging without the support box and without the Woovi key", () => {
    const entries = repositoryEntries();
    const { vars } = webOf(entries).env.staging;
    vars.BILLING_SELF_SERVICE_ENABLED = "false";
    vars.BILLING_SUPPORT_EMAIL = "";
    vars.WOOVI_WEBHOOK_PUBLIC_KEYS = "";
    expect(findIsolationProblems(entries)).toEqual([]);
  });

  it("refuses billing on in staging without the public key of Woovi", () => {
    const entries = repositoryEntries();
    webOf(entries).env.staging.vars.WOOVI_WEBHOOK_PUBLIC_KEYS = " ";
    expect(findIsolationProblems(entries)).toEqual([
      `${STAGING}: vars.BILLING_SELF_SERVICE_ENABLED "true" needs vars.WOOVI_WEBHOOK_PUBLIC_KEYS (without it every Woovi webhook answers 503)`,
    ]);
  });

  it("refuses a sandbox base URL in production, and a sandbox host in any variable of production", () => {
    const entries = repositoryEntries();
    const { vars } = webOf(entries).env.production;
    vars.ASAAS_BASE_URL = "https://api-sandbox.asaas.com/v3";
    vars.WOOVI_BASE_URL = undefined;
    vars.AUTH_EMAIL_FROM = "Polaris <x@pay.woovi-sandbox.com>";
    vars.CATALOG_ORIGIN = "https%3A%2F%2Fsandbox.asaas.com";
    expect(findIsolationProblems(entries)).toEqual([
      "web: env.production lacks vars.WOOVI_BASE_URL, which env.staging sets",
      `${PRODUCTION}: vars.ASAAS_BASE_URL must be exactly https://api.asaas.com/v3 (the production host of the provider)`,
      `${PRODUCTION}: vars.WOOVI_BASE_URL must be exactly https://api.woovi.com (the production host of the provider)`,
      `${PRODUCTION}: vars.AUTH_EMAIL_FROM must not name a sandbox host of Asaas or Woovi`,
      `${PRODUCTION}: vars.ASAAS_BASE_URL must not name a sandbox host of Asaas or Woovi`,
      `${PRODUCTION}: vars.CATALOG_ORIGIN must not name a sandbox host of Asaas or Woovi`,
    ]);
  });

  it("refuses a production URL in the built wrangler.json of staging", () => {
    const entries = repositoryEntries().map((entry) => ({
      ...entry,
      built: {
        ...entry.config.env.staging,
        assets: entry.config.assets,
        targetEnvironment: "staging",
      },
    }));
    const web = entryOf(entries, "web");
    web.built = {
      ...web.built,
      vars: { ...web.built.vars, WOOVI_BASE_URL: "https://api.woovi.com" },
    };
    expect(findIsolationProblems(entries)).toEqual([
      "web: built wrangler.json: vars.WOOVI_BASE_URL must be exactly https://api.woovi-sandbox.com (the sandbox of the provider)",
      "web: built wrangler.json: vars.WOOVI_BASE_URL must not name the production API of Asaas or Woovi (staging bills against the sandbox only)",
    ]);
  });
});

describe("the remote Hyperdrive check", () => {
  const good = {
    caching: { disabled: true },
    origin: {
      host: "ep-staging.example.neon.tech",
      user: "polaris_staging_tenant",
    },
  };

  it("passes a configuration on the staging host, without caching and with a runtime login", () => {
    expect(
      findHyperdriveProblems("HYPERDRIVE", good, "ep-staging.example.neon.tech")
    ).toEqual([]);
  });

  it("refuses another host, caching on or the owner login", () => {
    expect(
      findHyperdriveProblems(
        "HYPERDRIVE",
        {
          caching: { disabled: false },
          origin: {
            host: "ep-production.example.neon.tech",
            user: "neondb_owner",
          },
        },
        "ep-staging.example.neon.tech"
      )
    ).toEqual([
      "HYPERDRIVE: Hyperdrive points to another host than the staging database, or to the pooler",
      "HYPERDRIVE: query caching must be disabled",
      "HYPERDRIVE: Hyperdrive must log in as a staging runtime login, never as the database owner",
    ]);
  });

  it("refuses to run without the expected host", () => {
    expect(findHyperdriveProblems("HYPERDRIVE", good, undefined)).toEqual([
      "STAGING_DATABASE_HOST is not set",
    ]);
  });
});

describe("the JSONC reader", () => {
  it("keeps // inside strings and drops comments and trailing commas", () => {
    expect(
      parseJsonc(`{
        // a comment
        "url": "postgresql://user@host/db", /* block */
        "list": [1, 2,],
      }`)
    ).toEqual({ list: [1, 2], url: "postgresql://user@host/db" });
  });
});
