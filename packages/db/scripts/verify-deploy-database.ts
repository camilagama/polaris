import assert from "node:assert/strict";
import { Client } from "pg";
import {
  checkHardening,
  checkMarker,
  checkOwner,
} from "./deploy-database-checks";
import { deployDatabaseTarget } from "./deploy-database-target";
import { markerComment } from "./environment-marker";
import { poolerPattern, sqlState } from "./sales-gate-support";

/**
 * The deploy database check (ADR 0097), read-only: it changes nothing. It runs for staging (the default) or, with
 * `--env production`, for production, with the owner's direct URL of that environment (`STAGING_MIGRATOR_DATABASE_URL`
 * or `PRODUCTION_MIGRATOR_DATABASE_URL`, see `deploy-database-target.ts`), never through the pooler, and refuses any
 * database whose marker (the database comment `polaris.environment=<environment>`, written once by the owner: Neon
 * gives no superuser, see `environment-marker.ts`) is not the one of that environment,
 * so a wrong URL never migrates or reads another environment.
 *
 * - `before-migrate`: the marker, and the migrator is the owner of the database and of schema public
 *   (release checklist, item 3: a REVOKE by someone else is only a WARNING, without effect); and every table with forced
 *   row security belongs to a superuser or to a role with BYPASSRLS (`forcedTableOwnerWithoutBypass`): an owner without
 *   it would see zero rows in a data migration, so the deploy stops before migrating (and so does a migrator without it);
 *   and the backup login `polaris_backup_reader`, when it exists, has exactly the attributes of `backup-reader.ts`
 *   (the end-state checks of the migrations refuse it otherwise: the deploy stops with the diagnosis, not in the migrate).
 * - `after-migrate`: the marker; the read-only part of the definer-hardening gate (ADR 0093), which includes that
 *   every SECURITY DEFINER function belongs to a `polaris_*_owner` role (`foreignOwner`: one left with the owner of the
 *   database runs with BYPASSRLS) and that the policies on `app.owner_scope.*` are each TO one owner role and read no
 *   setting of the runtime (`ownerScope`); that every table of public a `polaris_*` role uses has row security
 *   enabled and forced, with no exception since 0098 but the backup login with BYPASSRLS (`tableWithoutRowSecurity`), that the owner of every table with forced
 *   row security bypasses it (`forcedTableOwnerWithoutBypass`), that every grant under forced
 *   row security has a policy for its command (`rowSecurityWithoutPolicy`) and that every `app.owner_scope.*` read by a
 *   policy is written by a function of its owner (`scopeWithoutWriter`); PUBLIC has no TEMPORARY; every `polaris_*_owner` role and every role a runtime role reaches (the `*_runtime` groups and what they
 *   can SET to, inherit or administer with ADMIN OPTION, such as `polaris_closed_export_reader`) is NOLOGIN, NOSUPERUSER, NOCREATEROLE, NOCREATEDB,
 *   NOREPLICATION and NOBYPASSRLS, with a floor on how many were looked at, and no `*_owner` role is a member (INHERIT, SET or
 *   ADMIN OPTION) of any role (`owner-role-attributes.ts`); and every login other than the owner is a member of a
 *   `polaris_*_runtime` group (item 15), except the backup login `polaris_backup_reader`, which must have exactly the
 *   attributes of `backup-reader.ts` when it exists.
 *
 * The output lists names only: no URL, password or data.
 */
async function run() {
  const { environment, phase, url } = deployDatabaseTarget(
    process.argv.slice(2),
    process.env
  );
  // checked first: the parser's error may quote its input, and the input is the owner's URL
  if (!URL.canParse(url)) {
    throw new Error("the owner's URL is not a valid URL");
  }
  const parsed = new URL(url);
  assert.doesNotMatch(
    parsed.hostname,
    poolerPattern,
    "use the direct URL, not the pooler"
  );
  assert.ok(
    !parsed.searchParams.has("options"),
    "the URL must not carry connection options"
  );
  // read-only from the start of the session: a stray write fails instead of changing the environment
  const client = new Client({
    connectionString: url,
    options: "-c default_transaction_read_only=on",
  });
  await client.connect();
  try {
    await checkMarker(client, environment);
    const results = [`marker ${markerComment(environment)}`];
    results.push(
      ...(phase === "before-migrate"
        ? await checkOwner(client)
        : await checkHardening(client))
    );
    console.log(JSON.stringify({ environment, phase, results }, null, 2));
  } finally {
    await client.end();
  }
}

// name, SQLSTATE and message only: no stack, and never the URL
run().catch((error: unknown) => {
  const code = sqlState(error);
  const message =
    error instanceof Error
      ? `${error.name}${code ? `, ${code}` : ""}: ${error.message.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted]")}`
      : "unknown failure";
  console.error(`Deploy database check failed (${message})`);
  process.exitCode = 1;
});
