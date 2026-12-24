import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { isLocalGateHost } from "./gate-hosts";
import {
  CI_SUITE,
  checkCiOwnerSetup,
  ciJobSuites,
  copyDatabaseName,
  type DatabaseAclEntry,
  databaseAclStatements,
  drainQueue,
  type GateRun,
  gateWorkers,
  inheritedEnvironment,
  type PlannedRun,
  planGateRuns,
  runMarkers,
  runThenCleanUp,
  type SuperuserNeed,
  urlForDatabase,
} from "./gate-runs";
import { connectToGateTarget, validateGateTarget } from "./gate-target";

/**
 * Runs the PostgreSQL gates against disposable databases, never two at the same time on the same database.
 *
 * Gates inject failures through triggers on shared tables, so two gates must never run at the same time on the same
 * database; this runner is the single entry point (`bun run gates:all`, or `bun scripts/run-gates.ts <names...>`).
 * Against the local Postgres of the job, it copies the migrated database (`CREATE DATABASE … TEMPLATE`) once per worker
 * (4, or POLARIS_GATE_WORKERS) and the workers take the gates that touch only their own database from one queue; then
 * the gates of SERIAL_GATES (gate-runs.ts), which touch the roles of the cluster or depend on the gates before them, run
 * one at a time in the migrated database itself, in the order of the list below. There, "the gates before" a serial
 * gate are the serial gates before it: the parallel ones write in the copies. Against Neon every gate runs in the one
 * database, in order.
 *
 * Environment (read here, never printed):
 *   POLARIS_GATE_DATABASE_URL  direct (non-pooled) owner URL of the disposable database
 *   POLARIS_GATE_BRANCH        branch name, `prNN-...-gate`
 *   POLARIS_GATE_DATABASE      database name (default `neondb`)
 *   POLARIS_GATE_SUPERUSER_URL local Postgres only: a superuser of the same database, given only to the gates that
 *                              need one (`superuser`). Required when the target is the CI's local Postgres (CI=true):
 *                              the executor stops without it, and the owner of POLARIS_GATE_DATABASE_URL must NOT be a
 *                              superuser, so every other gate runs as on Neon, and a gate that proves more with a
 *                              superuser (`also`) runs twice, once as each. Outside the CI it is optional
 * The target must be on the list of hosts in gate-hosts.ts: a Neon disposable
 * endpoint, or a local Postgres when the process runs in CI (`CI=true`); any
 * other host is refused before a connection opens. Each gate script keeps its own checks; this
 * runner only maps the unified variables onto the per-gate ones and creates the
 * temporary login roles some gates need.
 */

const DEFAULT_CONCURRENCY_REPEAT = "3";
const lineBreak = /\r?\n/;
// a gate line starting with this prefix goes into the final JSON of the runner, passed or not (the seed of a property gate)
const notePrefix = "gate-note: ";
const urlPattern = /postgres(?:ql)?:\/\/\S+/gi;

interface Context {
  branch: string;
  /** Set in a copy of the migrated database: the gate gets the copy's URL in place of the inherited one. */
  copy: boolean;
  database: string;
  host: string;
  runtimeLogin: string;
  runtimeUrl: string;
  superuserUrl: string | undefined;
  url: string;
}

interface Gate {
  env: (context: Context) => Record<string, string>;
  /** Proves nothing without the job's own Postgres: never selected against Neon. */
  localOnly?: boolean;
  name: string;
  script: string;
  /** See gate-runs.ts: with POLARIS_GATE_SUPERUSER_URL set, `only` runs as the superuser and `also` runs as both. */
  superuser?: SuperuserNeed;
}

const salesEnv = (context: Context) => ({
  POLARIS_SALES_GATE_BRANCH: context.branch,
  POLARIS_SALES_GATE_DATABASE: context.database,
  POLARIS_SALES_GATE_DATABASE_URL: context.url,
});

// as a superuser they prove more (audit-retention: the append-only triggers under session_replication_role = replica;
// definer-hardening: the planted superusers, the database owner's edges and the attributes only a superuser gives);
// without one, as on Neon, that part is skipped and the gate says so
const superuserAlso = new Set(["audit-retention", "definer-hardening"]);

const gates: Gate[] = [
  ["sales-aggregate", "verify-sales-aggregate-gate.ts"],
  ["sale-transaction", "verify-sale-transaction-gate.ts"],
  ["sale-customer-link", "verify-sale-customer-link-gate.ts"],
  ["sale-cancellation", "verify-sale-cancellation-gate.ts"],
  ["sale-return", "verify-sale-return-gate.ts"],
  ["sale-dates", "verify-sale-dates-gate.ts"],
  ["gate4", "verify-gate4-sales-core.ts"],
  // generated sequences of stock and sale commands against an in-memory model (POLARIS_PROPERTY_RUNS)
  ["stock-property", "verify-stock-property-gate.ts"],
  ["review-hardening", "verify-review-hardening-gate.ts"],
  ["read-models", "verify-read-models-gate.ts"],
  ["expenses", "verify-expenses-gate.ts"],
  ["expense-recurrence", "verify-expense-recurrence-gate.ts"],
  ["economics", "verify-economics-gate.ts"],
  // the daily sales series of the Início's map, aggregated in SQL, equals the engine's daily series
  ["daily-sales", "verify-daily-sales-gate.ts"],
  // the period summary, aggregated in SQL, equals the engine in every field (scenarios and a property of 200 cases)
  ["period-summary-sql", "verify-period-summary-sql-gate.ts"],
  ["goals", "verify-goals-gate.ts"],
  // the store's low-stock limit: column, CHECK, update by column, isolation by store and audit
  ["stock-settings", "verify-stock-settings-gate.ts"],
  // the limit's save locks the store FOR NO KEY UPDATE: an insert with a foreign key to the store does not wait for it
  ["stock-settings-lock", "verify-stock-settings-lock-gate.ts"],
  // the "low" filter of the balance listing: above zero and at most the limit of the asking store, empty when off
  ["low-stock-filter", "verify-low-stock-filter-gate.ts"],
  // opening the Início writes nothing but the settling of an ended goal (AC-23), measured by pg_stat_user_tables
  ["home-writes", "verify-home-writes-gate.ts"],
  // lives in apps/web: the Início's derivation from one wide stock list equals its four filtered reads (home-inventory.ts)
  ["home-inventory", "../../../apps/web/scripts/verify-home-inventory-gate.ts"],
  // lives in apps/web: the text searches of stock and sales find what the device's own search finds (fold-text.ts)
  ["text-search", "../../../apps/web/scripts/verify-text-search-gate.ts"],
  ["billing-catalog", "verify-billing-catalog-gate.ts"],
  ["entitlements", "verify-entitlements-gate.ts"],
  ["billing-lifecycle", "verify-billing-lifecycle-gate.ts"],
  ["billing-trial-claims", "verify-billing-trial-claims-gate.ts"],
  // the payer's reservation (ADR 0101): one connection is enough, two checkouts of one payer never overlap
  ["billing-payer-reservation", "verify-billing-payer-reservation-gate.ts"],
  // the owner's billing self-service (ADR 0104, 0100): the new columns, the first charge, the limit, the safety net,
  // the reason of a cancellation, the audit of the requests and its cap, the operator's read of the window
  ["billing-self-service", "verify-billing-self-service-gate.ts"],
  // the owner's read of the plan (ADR 0104, PR C): the usage as the writes count it, the grant, each state
  ["billing-read-plan", "verify-billing-read-plan-gate.ts"],
  // the owner's commands (ADR 0104, PR D), with the real store and inbox: the refund by state, the anchor, the
  // database's clock, the lock that never waits and the limit; lives in apps/web, where the commands are
  [
    "billing-owner-commands",
    "../../../apps/web/scripts/verify-billing-owner-commands-gate.ts",
  ],
  // the operator's provider commands (ADR 0105), with the real store, inbox, ledger and lock: the refund once by the
  // state of the charge, the amount checked first, the decision in the ledger, the lock of another command
  [
    "billing-operator-commands",
    "../../../apps/web/scripts/verify-billing-operator-commands-gate.ts",
  ],
  // the store's command reservation (ADR 0066, 0104): one connection, one refund of two, no call past the deadline
  [
    "billing-command-reservation",
    "../../../apps/web/scripts/verify-billing-command-reservation-gate.ts",
  ],
  // the consumer of billing.notice (ADR 0104, PR G), with the real store, the real recipient and the Worker's wiring:
  // the notice in the fact's transaction, the sweep once, the order of the arguments, the purge, cases 3 and 4 of item 5
  [
    "billing-notice-consumer",
    "../../../apps/web/scripts/verify-billing-notice-consumer-gate.ts",
  ],
  ["operational-selection", "verify-operational-selection-gate.ts"],
  ["entitlement-grants", "verify-entitlement-grants-gate.ts"],
  ["public-catalog", "verify-public-catalog-gate.ts"],
  ["platform-principals", "verify-platform-principals-gate.ts"],
  ["admin-diagnostics", "verify-admin-diagnostics-gate.ts"],
  ["admin-support", "verify-admin-support-gate.ts"],
  ["admin-suspension", "verify-admin-suspension-gate.ts"],
  ["entry-art", "verify-entry-art-gate.ts"],
  ["privacy-cases", "verify-privacy-cases-gate.ts"],
  ["data-export", "verify-data-export-gate.ts"],
  ["organization-closure", "verify-organization-closure-gate.ts"],
  // closing the organization cancels the renewal (ADR 0074, L4): the request in the closure, the retry by state
  ["renewal-cancellation", "verify-renewal-cancellation-gate.ts"],
  // the closed organization, read-only until the purge (ADR 0081): its state, its copy, the reader and the two barriers
  [
    "closed-organization-readonly",
    "verify-closed-organization-readonly-gate.ts",
  ],
  ["customer-anonymization", "verify-customer-anonymization-gate.ts"],
  ["deletion-ledger", "verify-deletion-ledger-gate.ts"],
  // lives in apps/web: it runs the real purge job against the database, with an in-memory bucket
  [
    "organization-purge",
    "../../../apps/web/scripts/verify-organization-purge-gate.ts",
  ],
  // the audit of the tenant survives the purge, is immutable and leaves only by period (ADR 0081, amended)
  ["audit-retention", "verify-audit-retention-gate.ts"],
  // the live purge functions against the domain; mandatory before a PR that recreates one of them
  ["purge-functions", "verify-purge-functions-gate.ts"],
  ["event-outbox", "verify-event-outbox-gate.ts"],
  ["outbox-dispatcher", "verify-outbox-dispatcher-gate.ts"],
  ["dead-letter", "verify-dead-letter-gate.ts"],
  ["scheduled-jobs", "verify-scheduled-jobs-gate.ts"],
  ["access-log", "verify-access-log-gate.ts"],
  // the lock of the sign-in by password (ADR 0100): the 5th failure, the release, the reservation, the expiry
  ["login-lock", "verify-login-lock-gate.ts"],
  // lives in apps/web: the Worker's hasher against the bcrypt of pgcrypto (0112), who reaches it, the old hash refused
  ["password-hash", "../../../apps/web/scripts/verify-password-hash-gate.ts"],
  // the purge of the user who never verified the e-mail (ADR 0100, Q-D2): every condition together, the limit, the audit
  ["unverified-user-purge", "verify-unverified-user-purge-gate.ts"],
  // the record of acceptance of the terms and the privacy policy (ADR 0100): append-only, per user, the minimum version, no IP
  ["legal-acceptance", "verify-legal-acceptance-gate.ts"],
  ["definer-hardening", "verify-definer-hardening-gate.ts"],
  // the owners of the sync triggers, the epoch bump and the onboarding (0095): matrix, scope, fail-closed, planted defects
  ["definer-owners", "verify-definer-owners-gate.ts"],
  // lives in apps/web: it runs the real Better Auth against the database with the log function's EXECUTE revoked
  [
    "access-log-login",
    "../../../apps/web/scripts/verify-access-log-login-gate.ts",
  ],
  ["media-commands", "verify-media-commands-gate.ts"],
  ["offline-devices", "verify-offline-devices-gate.ts"],
  ["device-sessions", "verify-device-sessions-gate.ts"],
  // row security with FORCE on Better Auth's tables and the auth audit (0098): catalog, real logins, planted defects
  ["auth-tables-row-security", "verify-auth-tables-row-security-gate.ts"],
  // one account per (provider_id, account_id) (0106): Better Auth 1.7 refuses a key held by two rows
  ["account-key", "verify-account-key-gate.ts"],
  // size ceilings of the catalog in code points, the domain numbers (0107): option value 80, SKU 64
  ["catalog-size-ceilings", "verify-catalog-size-ceilings-gate.ts"],
  // deleting a product: only an archived one, the hourly cap per store, the database's clock, READ COMMITTED, the race for the last place
  ["product-delete", "verify-product-delete-gate.ts"],
  ["offline-lease", "verify-offline-lease-gate.ts"],
  ["sync-log", "verify-sync-log-gate.ts"],
  // the cover of a product (the image of lowest position): the reads, one sync change per image command, the plan
  ["product-cover", "verify-product-cover-gate.ts"],
  // the list of products with its variants: one more query, the same store and status, never another store's price
  ["product-list-variants", "verify-product-list-variants-gate.ts"],
  ["bootstrap", "verify-bootstrap-gate.ts"],
  ["sync-push", "verify-sync-push-gate.ts"],
  ["offline-product", "verify-offline-product-gate.ts"],
  ["offline-customer", "verify-offline-customer-gate.ts"],
  ["offline-stock", "verify-offline-stock-gate.ts"],
  ["offline-sale", "verify-offline-sale-gate.ts"],
  // lives in apps/web: it needs the real offline client and the real server handlers
  ["offline-e2e", "../../../apps/web/scripts/verify-offline-e2e-gate.ts"],
  // lives in apps/web: the use case of a product with its price and opening stock, on the real schema (AC-24)
  [
    "product-opening-stock",
    "../../../apps/web/scripts/verify-product-opening-stock-gate.ts",
  ],
  // lives in apps/web: the import of a spreadsheet, a row per transaction with the lock of the name (corte 2.5)
  ["product-import", "../../../apps/web/scripts/verify-product-import-gate.ts"],
].map(([name, script]) => ({
  env: salesEnv,
  name: name as string,
  script: script as string,
  ...(superuserAlso.has(name as string) ? { superuser: "also" as const } : {}),
}));

gates.push(
  {
    env: (context) => ({
      POLARIS_GATE2_TEST_CONFIRM_DISPOSABLE: "gate2-runtime-proof",
      POLARIS_GATE2_TEST_DATABASE_URL: context.url,
      POLARIS_GATE2_TEST_EXPECTED_HOSTNAME: context.host,
    }),
    name: "gate2-runtime",
    script: "verify-gate2-runtime.ts",
  },
  {
    env: (context) => ({
      POLARIS_INVENTORY_GATE_CONFIRM_DISPOSABLE: "polaris-pr31-inventory-gate",
      POLARIS_INVENTORY_GATE_DATABASE_URL: context.url,
      POLARIS_INVENTORY_GATE_EXPECTED_HOSTNAME: context.host,
    }),
    name: "inventory",
    script: "verify-inventory-gate.ts",
  },
  {
    env: (context) => ({
      POLARIS_CUSTOMER_GATE_BRANCH: context.branch,
      POLARIS_CUSTOMER_GATE_DATABASE_URL: context.url,
    }),
    name: "customers",
    script: "verify-customers-gate.ts",
  },

  {
    env: (context) => ({
      POLARIS_MEDIA_UPLOAD_GATE_CONFIRM_DISPOSABLE: context.branch,
      POLARIS_MEDIA_UPLOAD_GATE_DATABASE_URL: context.url,
      POLARIS_MEDIA_UPLOAD_GATE_EXPECTED_HOSTNAME: context.host,
      POLARIS_MEDIA_UPLOAD_GATE_RUNTIME_DATABASE_URL: context.runtimeUrl,
    }),
    name: "media-upload",
    script: "verify-media-upload-gate.ts",
  },
  // the media tables' schema: FORCE RLS, the runtime's column grants, the link triggers and the tombstone guard
  {
    env: (context) => ({
      POLARIS_MEDIA_GATE_CONFIRM_DISPOSABLE: "polaris-pr33-media-schema-gate",
      POLARIS_MEDIA_GATE_DATABASE_URL: context.url,
      POLARIS_MEDIA_GATE_EXPECTED_HOSTNAME: context.host,
      POLARIS_MEDIA_GATE_RUNTIME_DATABASE_URL: context.runtimeUrl,
    }),
    name: "media-schema",
    script: "verify-media-gate.ts",
  },
  // the cleanup claim of the stored objects: the definer's owner and grants, and the lock against a concurrent insert
  {
    env: (context) => ({
      POLARIS_MEDIA_DERIVATIVES_GATE_BRANCH: context.branch,
      POLARIS_MEDIA_DERIVATIVES_GATE_DATABASE_URL: context.url,
      POLARIS_MEDIA_DERIVATIVES_GATE_EXPECTED_HOSTNAME: context.host,
      POLARIS_MEDIA_DERIVATIVES_GATE_TENANT_DATABASE_URL: context.runtimeUrl,
    }),
    name: "media-derivatives",
    script: "verify-media-derivatives-gate.ts",
  },
  {
    env: (context) => ({
      POLARIS_TENANT_CONTEXT_TEST_CONFIRM_DISPOSABLE:
        "polaris-pr22-tenant-context-disposable",
      POLARIS_TENANT_CONTEXT_TEST_DATABASE_URL: context.url,
      POLARIS_TENANT_CONTEXT_TEST_EXPECTED_HOSTNAME: context.host,
    }),
    name: "tenant-context",
    script: "verify-tenant-context-gate.ts",
  },
  // the environment marker as a database comment (ADR 0097): a throwaway database and a non-superuser owner, which the runner
  // (a superuser) creates; on Neon the owner is not one, so the gate has nothing to prove there
  {
    env: salesEnv,
    localOnly: true,
    name: "environment-marker",
    script: "verify-environment-marker-gate.ts",
    superuser: "only",
  },
  // the activation funnel (corte 2.4, ADR 0071 amended): its fixtures write sale headers without items and its measure
  // loads auto_explain, both only for a superuser, so the job's Postgres only
  {
    env: salesEnv,
    localOnly: true,
    name: "activation-funnel",
    script: "verify-activation-funnel-gate.ts",
    superuser: "only",
  },
  // the candidates of the activation series (ADR 0106, D3 to D6): its cases suspend, inside a transaction rolled back,
  // the stores the other gates left, and write sale headers whose items the deferred checks never see
  {
    env: salesEnv,
    localOnly: true,
    name: "activation-candidates",
    script: "verify-activation-candidates-gate.ts",
  },
  // the M3 of the activation (ADR 0106, D9): its cases mark internal, inside a transaction rolled back, the stores the
  // other gates left, and write sale headers whose items the deferred checks never see
  {
    env: salesEnv,
    localOnly: true,
    name: "activation-returns",
    script: "verify-activation-returns-gate.ts",
  },
  // lives in apps/admin: the Admin Worker through its real fetch in workerd (Access simulated), against the job's Postgres.
  // Local Postgres only: the harness refuses any other host (the Neon proof of the Worker is the staging smoke).
  {
    env: salesEnv,
    localOnly: true,
    name: "admin-worker",
    script: "verify-admin-worker-gate.ts",
  },
  // lives in apps/web: serves the PR11 route from a local server and runs the RLS gate against it.
  // Local Postgres only: on Neon the proof goes through the Worker and Hyperdrive (`poc:rls:verify`).
  {
    env: (context) => ({
      POLARIS_RLS_ADMIN_DATABASE_URL: context.url,
      POLARIS_RLS_CONFIRM_DISPOSABLE: "polaris-pr11-rls-gate",
      POLARIS_RLS_EXPECTED_HOSTNAME: context.host,
      POLARIS_RLS_RUNTIME_DATABASE_URL: context.runtimeUrl,
    }),
    localOnly: true,
    name: "rls",
    script: "../../../apps/web/scripts/verify-rls-ci-gate.ts",
  },
  // every migration replayed by an owner who is not a superuser, as on Neon. It parks the polaris_* roles of the gate
  // database for the replay and gives them back, leaving nothing else behind (see the header of the script)
  {
    env: salesEnv,
    localOnly: true,
    name: "migrations-without-superuser",
    script: "verify-migrations-without-superuser-gate.ts",
    superuser: "only",
  },
  // lives in apps/web: the Worker's hourly sweep of the activation series (ADR 0106, D5 and D6), with the real billing
  // store. Before the Workers' gates, like the other gates: its sweeps also record the stores the gates before left, and
  // it deletes the activation.notice events it wrote, so the dispatcher of web-worker finds none of them
  {
    env: salesEnv,
    localOnly: true,
    name: "activation-sweep",
    script: "../../../apps/web/scripts/verify-activation-sweep-gate.ts",
  },
  // lives in apps/web and apps/catalog: the Web and Catalog Workers through their own handlers in workerd, against the job's Postgres.
  // Local Postgres only, like admin-worker. They are the last gates of the list, which is the order they run in (not the order of a
  // suite): the scheduled jobs of the Web Worker run for real against what the gates before left.
  {
    env: salesEnv,
    localOnly: true,
    name: "web-worker",
    script: "verify-web-worker-gate.ts",
  },
  {
    env: salesEnv,
    localOnly: true,
    name: "catalog-worker",
    script: "verify-catalog-worker-gate.ts",
  },
  // the notices of the billing cycle and the welcome (ADR 0104, 0101): last, because its sweep of the welcome reads
  // every store of the last 24 hours and records the welcome of the ones the other gates left
  {
    env: salesEnv,
    name: "billing-notices",
    script: "verify-billing-notices-gate.ts",
  }
);

// the catalog of public read before any other gate runs, so what it sees is the migrated database and nothing a gate left;
// local Postgres only: it proves nothing about the schemas a Neon project adds
gates.unshift({
  env: salesEnv,
  localOnly: true,
  name: "rls-forced-catalog",
  script: "verify-rls-forced-catalog-gate.ts",
});

/**
 * Named suites. `gate3` proves catalog, stock and private media (plan Gate 3);
 * `gate4` proves the sales core (plan Gate 4). `all` is every gate. `concurrency`
 * is the races of the system (docs/architecture/concurrency-matrix.md): the gates
 * whose races hold the contended lock, start together and fail if they never
 * competed (concurrency-support.ts). Every one of them is also in `ci`, so the
 * suite adds no gate; it only runs the races alone and repeated, in the nightly
 * `Concurrency nightly` workflow (3 rounds) and by hand before a release.
 */
const suites: Record<string, string[]> = {
  // What the CI job runs against its own Postgres 18 service: the gates that do
  // not depend on Neon-specific roles or hostnames.
  ci: [
    "rls-forced-catalog",
    "sales-aggregate",
    "sale-transaction",
    "sale-customer-link",
    "sale-cancellation",
    "sale-return",
    "sale-dates",
    "gate4",
    "stock-property",
    "review-hardening",
    "read-models",
    "expenses",
    "expense-recurrence",
    "economics",
    "daily-sales",
    "period-summary-sql",
    "goals",
    "stock-settings",
    "stock-settings-lock",
    "low-stock-filter",
    "home-writes",
    "home-inventory",
    "text-search",
    "billing-catalog",
    "entitlements",
    "billing-lifecycle",
    "billing-trial-claims",
    "billing-payer-reservation",
    "billing-self-service",
    "billing-read-plan",
    "billing-owner-commands",
    "billing-operator-commands",
    "billing-command-reservation",
    "billing-notices",
    "billing-notice-consumer",
    "operational-selection",
    "entitlement-grants",
    "public-catalog",
    "platform-principals",
    "admin-diagnostics",
    "admin-support",
    "admin-suspension",
    "entry-art",
    "activation-funnel",
    "activation-candidates",
    "activation-returns",
    "admin-worker",
    "privacy-cases",
    "data-export",
    "organization-closure",
    "renewal-cancellation",
    "closed-organization-readonly",
    "customer-anonymization",
    "deletion-ledger",
    "organization-purge",
    "audit-retention",
    "purge-functions",
    "event-outbox",
    "outbox-dispatcher",
    "dead-letter",
    "scheduled-jobs",
    "access-log",
    "login-lock",
    "password-hash",
    "unverified-user-purge",
    "legal-acceptance",
    "definer-hardening",
    "definer-owners",
    "environment-marker",
    "access-log-login",
    "media-commands",
    "offline-devices",
    "device-sessions",
    "auth-tables-row-security",
    "account-key",
    "catalog-size-ceilings",
    "product-delete",
    "offline-lease",
    "sync-log",
    "product-cover",
    "product-list-variants",
    "bootstrap",
    "sync-push",
    "offline-product",
    "offline-customer",
    "offline-stock",
    "offline-sale",
    "offline-e2e",
    // the creation of a product with its opening stock, and the import that runs it a row at a time
    "product-opening-stock",
    "product-import",
    "inventory",
    "customers",
    "media-upload",
    "media-schema",
    "media-derivatives",
    "tenant-context",
    "rls",
    "migrations-without-superuser",
    "activation-sweep",
    "web-worker",
    "catalog-worker",
  ],
  // Run it on a fresh database (the gates are not rerunnable on one that already ran them).
  // POLARIS_CONCURRENCY_REPEAT sets the rounds of each race (default 3 here, 1 in `ci`).
  concurrency: [
    "sale-transaction",
    "sale-customer-link",
    "sale-cancellation",
    "sale-return",
    "inventory",
    "offline-stock",
    "offline-sale",
    "sync-push",
    "billing-lifecycle",
    "billing-trial-claims",
    "entitlements",
    "admin-suspension",
    "organization-closure",
    "device-sessions",
  ],
  gate3: [
    "gate2-runtime",
    "inventory",
    "media-upload",
    "media-schema",
    "media-derivatives",
    "media-commands",
    "review-hardening",
  ],
  gate4: [
    "sales-aggregate",
    "sale-transaction",
    "sale-customer-link",
    "sale-cancellation",
    "sale-return",
    "sale-dates",
    "gate4",
    "stock-property",
    "customers",
    "read-models",
  ],
  // Phase 5 (offline): grows with every offline gate.
  gate5: [
    "offline-devices",
    "device-sessions",
    "offline-lease",
    "sync-log",
    "product-cover",
    "bootstrap",
    "sync-push",
    "offline-product",
    "offline-customer",
    "offline-stock",
    "offline-sale",
    "offline-e2e",
  ],
  // Phase 6 (expenses and analytics): grows with every gate of the phase.
  gate6: [
    "expenses",
    "expense-recurrence",
    "economics",
    "daily-sales",
    "period-summary-sql",
    "goals",
  ],
  // Phase 7 (billing and entitlements): grows with every gate of the phase.
  gate7: [
    "billing-catalog",
    "entitlements",
    "billing-lifecycle",
    "billing-trial-claims",
    "operational-selection",
    "entitlement-grants",
  ],
  // Phase 8 (public catalog): grows with every gate of the phase.
  gate8: ["public-catalog", "catalog-worker"],
  // Phase 9 (admin): grows with every gate of the phase.
  gate9: [
    "platform-principals",
    "admin-diagnostics",
    "admin-support",
    "admin-suspension",
    "entry-art",
    "activation-funnel",
    "admin-worker",
  ],
  // Phase 10 (privacy): grows with every gate of the phase.
  gate10: [
    "organization-closure",
    "renewal-cancellation",
    "closed-organization-readonly",
    "customer-anonymization",
    "deletion-ledger",
    "privacy-cases",
    "data-export",
    "organization-purge",
    "audit-retention",
    "purge-functions",
  ],
  // Phase 11 (async infrastructure): grows with every gate of the phase.
  gate11: [
    "event-outbox",
    "outbox-dispatcher",
    "dead-letter",
    "scheduled-jobs",
    "web-worker",
  ],
};

// The jobs of the CI: `ci-database` is `ci` without the gates that run in a job of their own (CI_SEPARATE_JOBS), and each
// of those has its own suite; `ci` itself stays the whole list, for one job or for a run by hand
Object.assign(suites, ciJobSuites(suites[CI_SUITE] as string[]));

function withVerifyFull(url: string): string {
  const parsed = new URL(url);
  parsed.searchParams.set("sslmode", "verify-full");
  return parsed.toString();
}

function redact(line: string): string {
  return line.replace(urlPattern, "[redacted]");
}

function runGate(
  gate: Gate,
  context: Context,
  run: GateRun
): Promise<{
  code: number;
  lines: string[];
  notes: string[];
  seconds: number;
}> {
  return new Promise((resolve) => {
    const started = Date.now();
    const lines: string[] = [];
    const notes: string[] = [];
    const superuserUrl = run.asSuperuser ? context.superuserUrl : undefined;
    const inherited = inheritedEnvironment(process.env);
    const child = spawn(process.execPath, [`scripts/${gate.script}`], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: {
        ...inherited,
        ...runMarkers(run),
        ...(superuserUrl
          ? {
              ...gate.env({ ...context, url: superuserUrl }),
              DATABASE_URL: superuserUrl,
              POLARIS_GATE_DATABASE_URL: superuserUrl,
            }
          : gate.env(context)),
        ...(context.copy
          ? {
              DATABASE_URL: context.url,
              POLARIS_GATE_DATABASE_URL: context.url,
            }
          : {}),
        POLARIS_GATE_BRANCH: context.branch,
        POLARIS_GATE_DATABASE: context.database,
        POLARIS_GATE_RUNTIME_LOGIN: context.runtimeLogin,
      },
    });
    const collect = (chunk: Buffer) => {
      for (const line of chunk.toString().split(lineBreak)) {
        if (line.trim()) {
          if (line.startsWith(notePrefix)) {
            notes.push(redact(line.slice(notePrefix.length)));
          }
          lines.push(redact(line));
        }
      }
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    // a gate that cannot start is a failed gate, with the reason in its output
    child.on("error", (error) => {
      lines.push(redact(`the gate did not start: ${String(error)}`));
    });
    const timer = setTimeout(() => child.kill(), 30 * 60_000);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        code: code ?? 1,
        lines,
        notes,
        seconds: Math.round((Date.now() - started) / 1000),
      });
    });
  });
}

async function isSuperuser(client: Client): Promise<boolean> {
  const result = await client.query<{ rolsuper: boolean }>(
    "SELECT rolsuper FROM pg_roles WHERE rolname = current_user"
  );
  return result.rows[0]?.rolsuper === true;
}

/**
 * The superuser URL of the gates that need one, checked against the owner's: the same local host and database, a real
 * superuser, and an owner that is not one (the configuration that proves the other gates without superuser).
 */
async function superuserTarget(input: {
  admin: Client;
  branch: string;
  database: string;
  host: string;
  isLocalCi: boolean;
}): Promise<string | undefined> {
  const url = process.env.POLARIS_GATE_SUPERUSER_URL;
  await checkCiOwnerSetup({
    hasSuperuserUrl: Boolean(url),
    isLocalCi: input.isLocalCi,
    ownerIsSuperuser: () => isSuperuser(input.admin),
  });
  if (!url) {
    return undefined;
  }
  const parsed = validateGateTarget({
    branch: input.branch,
    database: input.database,
    url,
  });
  if (!input.isLocalCi || parsed.host !== input.host) {
    throw new Error(
      "POLARIS_GATE_SUPERUSER_URL is for the local Postgres of the job only, on the same host as the owner."
    );
  }
  const { admin } = await connectToGateTarget({
    branch: input.branch,
    database: input.database,
    url,
  });
  try {
    if (!(await isSuperuser(admin))) {
      throw new Error("POLARIS_GATE_SUPERUSER_URL is not a superuser.");
    }
  } finally {
    await admin.end();
  }
  return url;
}

/**
 * Runs one gate and prints its block in one write, so the blocks of parallel gates never interleave: the gate, the
 * database it ran in, the result, its notes and, when it failed, its whole output.
 */
async function runAndReport(
  gate: Gate,
  context: Context,
  run: GateRun
): Promise<GateResult> {
  console.log(`>>> ${run.label} [${context.database}]`);
  const result = await runGate(gate, context, run);
  const status = result.code === 0 ? "passed" : "failed";
  const block = [
    `=== ${run.label} [${context.database}]`,
    `    ${status} in ${result.seconds}s`,
    ...result.notes.map((note) => `    note: ${note}`),
    ...(result.code === 0 ? [] : result.lines.map((line) => `    | ${line}`)),
  ];
  console.log(block.join("\n"));
  return {
    database: context.database,
    gate: run.label,
    ...(result.notes.length > 0 ? { notes: result.notes } : {}),
    seconds: result.seconds,
    status,
  };
}

interface GateResult {
  database: string;
  gate: string;
  notes?: string[];
  seconds: number;
  status: string;
}

function quotedIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

const DATABASE_SQL = `SELECT shobj_description(d.oid, 'pg_database') AS comment,
       d.datacl IS NULL AS default_acl,
       EXISTS (SELECT 1 FROM pg_db_role_setting AS s WHERE s.setdatabase = d.oid) AS has_settings
  FROM pg_database AS d WHERE d.datname = $1`;

// the owner of each database as "owner", so the copy (owned by the runner) compares with its template
const DATABASE_ACL_SQL = `SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' WHEN a.grantee = d.datdba THEN 'owner'
            ELSE pg_get_userbyid(a.grantee) END AS grantee,
       CASE WHEN a.grantor = d.datdba THEN 'owner' ELSE pg_get_userbyid(a.grantor) END AS grantor,
       a.privilege_type, a.is_grantable
  FROM pg_database AS d CROSS JOIN LATERAL aclexplode(d.datacl) AS a
 WHERE d.datname = $1
 ORDER BY 1, 2, 3, 4`;

interface DatabaseRow {
  comment: string | null;
  default_acl: boolean;
  has_settings: boolean;
}

async function readDatabase(
  admin: Client,
  name: string
): Promise<{ acl: DatabaseAclEntry[] | null; row: DatabaseRow }> {
  const [row] = (await admin.query<DatabaseRow>(DATABASE_SQL, [name])).rows;
  if (!row) {
    throw new Error(`The database ${name} does not exist.`);
  }
  const acl = (await admin.query<DatabaseAclEntry>(DATABASE_ACL_SQL, [name]))
    .rows;
  return { acl: row.default_acl ? null : acl, row };
}

/**
 * Copies the migrated database for a worker: the contents through `CREATE DATABASE … TEMPLATE`, then what the copy
 * does not take from its template (the database's ACL and comment), checked against the template afterwards. A
 * database-level setting (`ALTER DATABASE … SET`) is not copied either, so a template with one stops the run.
 */
async function createCopy(
  admin: Client,
  template: string,
  copy: string
): Promise<void> {
  const source = await readDatabase(admin, template);
  if (source.row.has_settings) {
    throw new Error(
      `The database ${template} has settings of its own (ALTER DATABASE … SET), which a copy would lose: run with POLARIS_GATE_WORKERS=1.`
    );
  }
  await admin.query(
    `DROP DATABASE IF EXISTS ${quotedIdentifier(copy)} WITH (FORCE)`
  );
  await admin.query(
    `CREATE DATABASE ${quotedIdentifier(copy)} TEMPLATE ${quotedIdentifier(template)}`
  );
  const owner = (
    await admin.query<{ owner: string }>("SELECT current_user AS owner")
  ).rows[0]?.owner;
  if (!owner) {
    throw new Error("The runner could not read its own user.");
  }
  const acl = source.acl?.map((entry) => ({
    ...entry,
    grantee: entry.grantee === "owner" ? owner : entry.grantee,
  }));
  for (const statement of databaseAclStatements(copy, owner, acl ?? null)) {
    // biome-ignore lint/performance/noAwaitInLoops: one session, one statement after another
    await admin.query(statement);
  }
  if (source.row.comment !== null) {
    await admin.query(
      `COMMENT ON DATABASE ${quotedIdentifier(copy)} IS ${admin.escapeLiteral(source.row.comment)}`
    );
  }
  const target = await readDatabase(admin, copy);
  if (
    JSON.stringify(target.acl) !== JSON.stringify(source.acl) ||
    target.row.comment !== source.row.comment
  ) {
    throw new Error(
      `The copy ${copy} does not have the privileges or the comment of ${template}.`
    );
  }
}

async function runParallel(
  admin: Client,
  context: Context,
  runs: PlannedRun<Gate>[],
  workers: number
): Promise<GateResult[]> {
  const copies = Array.from(
    { length: Math.min(workers, runs.length) },
    (_, index) => copyDatabaseName(context.database, index + 1)
  );
  const created: string[] = [];
  return await runThenCleanUp(
    async () => {
      for (const copy of copies) {
        // listed before the CREATE, so a copy whose ACL or comment fails afterwards is dropped too
        created.push(copy);
        // biome-ignore lint/performance/noAwaitInLoops: a template is copied only while nothing else is connected to it
        await createCopy(admin, context.database, copy);
      }
      console.log(
        `--- ${runs.length} runs in parallel, in ${copies.length} copies of ${context.database}: ${copies.join(", ")}`
      );
      return await drainQueue(runs, copies.length, ({ gate, run }, worker) => {
        const database = copies[worker - 1] as string;
        return runAndReport(
          gate,
          {
            ...context,
            copy: true,
            database,
            runtimeUrl: urlForDatabase(context.runtimeUrl, database),
            superuserUrl: undefined,
            url: urlForDatabase(context.url, database),
          },
          run
        );
      });
    },
    async () => {
      const failures: unknown[] = [];
      for (const copy of created) {
        // biome-ignore lint/performance/noAwaitInLoops: one session, one statement after another
        await admin
          .query(
            `DROP DATABASE IF EXISTS ${quotedIdentifier(copy)} WITH (FORCE)`
          )
          .catch((error: unknown) => failures.push(error));
      }
      if (failures.length > 0) {
        throw new AggregateError(
          failures,
          `${failures.length} copies of the database were not dropped: ${failures.map(String).join("; ")}`
        );
      }
    },
    (cleanupError) => {
      console.error(
        `Dropping the copies of the database also failed: ${redact(String(cleanupError))}`
      );
    }
  );
}

async function main() {
  const url = process.env.POLARIS_GATE_DATABASE_URL;
  const branch = process.env.POLARIS_GATE_BRANCH ?? "";
  const database = process.env.POLARIS_GATE_DATABASE ?? "neondb";
  if (!url) {
    throw new Error("POLARIS_GATE_DATABASE_URL is required.");
  }
  const parsed = validateGateTarget({ branch, database, url });
  const isLocalCi = isLocalGateHost(parsed.hostname);

  const wanted = process.argv
    .slice(2)
    .flatMap((argument) => suites[argument] ?? [argument]);
  const named = new Set(process.argv.slice(2));
  const eligible = gates.filter(
    (gate) => !gate.localOnly || isLocalCi || named.has(gate.name)
  );
  const selected = wanted.length
    ? eligible.filter((gate) => wanted.includes(gate.name))
    : eligible;
  if (selected.length === 0) {
    throw new Error(
      `No gate matches. Known: ${gates.map((gate) => gate.name).join(", ")}`
    );
  }
  if (!isLocalCi && selected.some((gate) => gate.localOnly)) {
    throw new Error(
      "A gate named here runs only against the CI Postgres; against Neon use its own command (poc:rls:verify)."
    );
  }

  console.log(
    `--- ${selected.length} gates selected (${process.argv.slice(2).join(" ") || "all"}): ${selected.map((gate) => gate.name).join(" ")}`
  );

  const workers = gateWorkers(process.env, isLocalCi);

  if (named.has("concurrency") && !process.env.POLARIS_CONCURRENCY_REPEAT) {
    process.env.POLARIS_CONCURRENCY_REPEAT = DEFAULT_CONCURRENCY_REPEAT;
  }

  const { admin } = await connectToGateTarget({ branch, database, url });
  let superuserUrl: string | undefined;
  try {
    superuserUrl = await superuserTarget({
      admin,
      branch,
      database,
      host: parsed.host,
      isLocalCi,
    });
  } catch (error) {
    await admin.end().catch(() => undefined);
    throw error;
  }
  const login = `polaris_gate_runner_${randomBytes(6).toString("hex")}`;
  const password = randomBytes(24).toString("hex");
  const results: GateResult[] = [];
  await runThenCleanUp(
    async () => {
      await admin.query(
        `CREATE ROLE "${login}" WITH LOGIN INHERIT PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`
      );
      await admin.query(`GRANT polaris_pr11_runtime TO "${login}"`);
      const runtime = new URL(url);
      runtime.username = login;
      runtime.password = password;
      const context: Context = {
        branch,
        copy: false,
        database,
        host: parsed.hostname,
        runtimeLogin: login,
        runtimeUrl: isLocalCi
          ? runtime.toString()
          : withVerifyFull(runtime.toString()),
        superuserUrl,
        url: isLocalCi ? url : withVerifyFull(url),
      };

      const plan = planGateRuns(selected, Boolean(superuserUrl), workers);
      if (plan.parallel.length > 0) {
        results.push(
          ...(await runParallel(admin, context, plan.parallel, workers))
        );
      }
      if (plan.serial.length > 0) {
        console.log(
          `--- ${plan.serial.length} runs one at a time, in ${database}`
        );
      }
      for (const { gate, run } of plan.serial) {
        // biome-ignore lint/performance/noAwaitInLoops: gates must run strictly one at a time on one database
        results.push(await runAndReport(gate, context, run));
      }
    },
    async () => {
      try {
        // DROP ROLE already removes the membership in the runtime role, so no REVOKE comes first
        await admin.query(`DROP ROLE IF EXISTS "${login}"`);
      } finally {
        await admin.end();
      }
    },
    (cleanupError) => {
      console.error(
        `Gate runner cleanup also failed: ${redact(String(cleanupError))}`
      );
    }
  );
  console.log(JSON.stringify({ branch, database, results }, null, 2));
  if (results.some((entry) => entry.status !== "passed")) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(`Gate runner failed: ${redact(String(error))}`);
  process.exitCode = 1;
});
