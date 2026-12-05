import assert from "node:assert/strict";
import type { Client } from "pg";
import { assertBackupReaderDocumented, BACKUP_READER } from "./backup-reader";
import {
  assertClean,
  findForcedTableOwnerWithoutBypass,
  findViolations,
  MIN_DEFINER_FUNCTIONS,
  RUNTIME_GROUP_PATTERN,
} from "./definer-hardening-checks";
import type { DeployEnvironment } from "./deploy-database-target";
import {
  declaredEnvironment,
  ENVIRONMENT_MARKER_SQL,
  type EnvironmentReadings,
  markerComment,
} from "./environment-marker";
import { assertOwnerRolesClean } from "./owner-role-attributes";

// roles Neon creates and manages itself: not logins of the app
const PLATFORM_ROLE = /^(cloud_admin|neon_superuser|neon_service|pg_.*)$/;

// The marker is the exact database comment (or the old stored form, for a superuser's database), never
// current_setting() alone: a connection option could fake that one.
export async function checkMarker(
  client: Client,
  environment: DeployEnvironment
) {
  const { rows } = await client.query<EnvironmentReadings>(
    ENVIRONMENT_MARKER_SQL
  );
  assert.equal(
    rows[0] ? declaredEnvironment(rows[0]) : null,
    environment,
    `the database marker ${markerComment(environment)} is missing or different: refusing to touch this database`
  );
}

function backupReaderResult(exists: boolean): string {
  return exists
    ? `login ${BACKUP_READER}: pg_read_all_data, BYPASSRLS, read-only, owns nothing`
    : `no backup login ${BACKUP_READER}`;
}

export async function checkOwner(client: Client) {
  const owner = await client.query<{
    database_owner: string;
    migrator: string;
    public_owner: string;
  }>(
    `SELECT pg_get_userbyid(d.datdba) AS database_owner,
            current_user AS migrator,
            pg_get_userbyid(n.nspowner) AS public_owner
       FROM pg_database d, pg_namespace n
      WHERE d.datname = current_database() AND n.nspname = 'public'`
  );
  const [row] = owner.rows;
  assert.ok(row);
  assert.equal(
    row.migrator,
    row.database_owner,
    "the migrator is not the database owner"
  );
  assert.ok(
    row.public_owner === "pg_database_owner" ||
      row.public_owner === row.migrator,
    "schema public belongs to another role than the migrator"
  );
  // with forced row security, a data migration sees rows only as a superuser or with BYPASSRLS (the role's own attribute)
  const bypass = await client.query<{ bypass: boolean }>(
    "SELECT rolsuper OR rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user"
  );
  assert.equal(
    bypass.rows[0]?.bypass,
    true,
    "the migrator is neither a superuser nor BYPASSRLS"
  );
  assert.deepEqual(
    await findForcedTableOwnerWithoutBypass(client),
    [],
    "tables with forced row security whose owner is neither a superuser nor BYPASSRLS (schema.table (owner))"
  );
  // the end-state checks of 0105 and 0141 raise on a backup login that is not the documented one: stop before migrating
  const backupReader = await assertBackupReaderDocumented(client);
  return [
    `the migrator ${row.migrator} owns the database and schema public (${row.public_owner})`,
    "the migrator and the owner of every table with forced row security are superusers or have BYPASSRLS",
    backupReaderResult(backupReader),
  ];
}

export async function checkHardening(client: Client) {
  // an empty or unmigrated database would have nothing to report: refuse it instead of passing
  const counts = await client.query<{ definers: number; groups: number }>(
    `SELECT (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE p.prosecdef AND n.nspname = 'public') AS definers,
            (SELECT count(*)::int FROM pg_roles WHERE rolname ~ $1) AS groups`,
    [RUNTIME_GROUP_PATTERN]
  );
  assert.ok(
    (counts.rows[0]?.definers ?? 0) >= MIN_DEFINER_FUNCTIONS,
    "fewer SECURITY DEFINER functions than the migrations create"
  );
  assert.ok((counts.rows[0]?.groups ?? 0) > 0, "no polaris_*_runtime group");
  assertClean(await findViolations(client));
  const temporary = await client.query<{ can_temp: boolean }>(
    "SELECT has_database_privilege('public', current_database(), 'TEMPORARY') AS can_temp"
  );
  assert.equal(temporary.rows[0]?.can_temp, false, "PUBLIC has TEMPORARY");
  const roles = await assertOwnerRolesClean(client);
  // every login the app uses belongs to a runtime group: the gate sees only those as runtime roles
  const logins = await client.query<{ groups: string[]; login: string }>(
    `SELECT r.rolname AS login,
            coalesce(array_agg(g.rolname::text ORDER BY g.rolname) FILTER (WHERE g.rolname ~ $1), '{}'::text[]) AS groups
       FROM pg_roles r
       LEFT JOIN pg_auth_members m ON m.member = r.oid
       LEFT JOIN pg_roles g ON g.oid = m.roleid
      WHERE r.rolcanlogin AND r.rolname <> current_user
      GROUP BY r.rolname
      ORDER BY 1`,
    [RUNTIME_GROUP_PATTERN]
  );
  const appLogins = logins.rows.filter(
    (row) => !(PLATFORM_ROLE.test(row.login) || row.login === BACKUP_READER)
  );
  const orphans = appLogins
    .filter((row) => row.groups.length === 0)
    .map((row) => row.login);
  assert.deepEqual(
    orphans,
    [],
    "logins that are not members of a polaris_*_runtime group"
  );
  const backupReader = await assertBackupReaderDocumented(client);
  return [
    "definer-hardening (read-only): no finding (search_path, TEMPORARY, CREATE, runtime reach, PUBLIC EXECUTE, foreignOwner, ownerScope, tableWithoutRowSecurity, forcedTableOwnerWithoutBypass, rowSecurityWithoutPolicy, scopeWithoutWriter)",
    "PUBLIC has no TEMPORARY on the database",
    `${roles.owners} polaris_*_owner roles and ${roles.reachable} roles a runtime role reaches: NOLOGIN, NOSUPERUSER, NOCREATEROLE, NOCREATEDB, NOREPLICATION, NOBYPASSRLS`,
    `the ${roles.owners} polaris_*_owner roles are members of no role`,
    ...appLogins.map((row) => `login ${row.login}: ${row.groups.join(", ")}`),
    backupReaderResult(backupReader),
  ];
}
