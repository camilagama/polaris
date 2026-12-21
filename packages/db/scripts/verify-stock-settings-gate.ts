import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { createDatabase } from "../src/client";
import {
  InvalidStockSettingsError,
  readStockSettings,
  saveStockSettings,
} from "../src/stock-settings-repository";
import {
  TenantAuthorizationError,
  type TenantRequestIdentity,
  type TenantRequestTransaction,
  withAuthorizedTenantTransaction,
} from "../src/tenant-transaction";
import {
  createTenantFixture,
  disposableHostPattern,
  expectSqlState,
  gateBranchPattern,
  journalMigrationCount,
  poolerPattern,
  redactedFailure,
  requiredEnvironment,
  runtimeRole,
  type TenantFixture,
  temporaryRuntimeUrl,
  withRuntimeSqlContext,
  withTenantAs,
} from "./sales-gate-support";

/**
 * The store's low-stock limit on a real PostgreSQL 18: a nullable column with no default and a CHECK
 * of 1 to 9999; a read that answers off for a store that never set it; a write that refuses what the contract
 * refuses; one store never changing another; the update granted by column to the runtime; the audit event; and the
 * column readable by the reader of a closed organization's export.
 */
const expectedDatabase =
  process.env.POLARIS_GATE_DATABASE ??
  process.env.POLARIS_SALES_GATE_DATABASE ??
  "neondb";

const CHECK_NAME = "organizations_low_stock_threshold_range";
const AUDIT_TYPE = "stock_alert.threshold_changed";
const MANAGE = "organization:manage";

const accepted: Array<number | null> = [null, 1, 9999];
const refused: unknown[] = [0, 10_000, -1, 1.5, "abc", Number.NaN, undefined];

/** One case after another: each one writes the same store. */
async function inOrder<T>(items: T[], step: (item: T) => Promise<void>) {
  await items.reduce(
    (previous, item) => previous.then(() => step(item)),
    Promise.resolve()
  );
}

async function run() {
  const branch = requiredEnvironment("POLARIS_SALES_GATE_BRANCH");
  assert.match(branch, gateBranchPattern);
  const adminUrl = requiredEnvironment("POLARIS_SALES_GATE_DATABASE_URL");
  const parsedAdminUrl = new URL(adminUrl);
  assert.match(parsedAdminUrl.hostname, disposableHostPattern);
  assert.doesNotMatch(parsedAdminUrl.hostname, poolerPattern);

  const admin = createDatabase(adminUrl, { maxConnections: 2 });
  let runtime: ReturnType<typeof createDatabase> | undefined;
  let loginRole: string | undefined;
  const tests: string[] = [];

  try {
    const server = await admin.pool.query<{
      database_name: string;
      server_version: string;
      server_version_num: string;
    }>(
      "SELECT current_database() AS database_name, current_setting('server_version') AS server_version, current_setting('server_version_num') AS server_version_num"
    );
    const [serverRow] = server.rows;
    assert.ok(serverRow);
    assert.equal(serverRow.database_name, expectedDatabase);
    assert.ok(Number(serverRow.server_version_num) >= 180_000);
    const migrations = await admin.pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM drizzle.__drizzle_migrations"
    );
    assert.equal(Number(migrations.rows[0]?.count), journalMigrationCount());
    tests.push(
      "disposable direct connection is PostgreSQL 18 with every migration replayed from scratch"
    );

    const column = await admin.pool.query<{
      column_default: string | null;
      data_type: string;
      is_nullable: string;
    }>(
      `SELECT column_default, data_type, is_nullable FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'organizations' AND column_name = 'low_stock_threshold'`
    );
    assert.deepEqual(column.rows, [
      { column_default: null, data_type: "integer", is_nullable: "YES" },
    ]);
    tests.push(
      "the column is an integer, nullable, with no default (a store that exists stays off, nothing backfilled)"
    );

    const tenantA: TenantFixture = await createTenantFixture(
      admin.pool,
      "stock settings A"
    );
    const tenantB: TenantFixture = await createTenantFixture(
      admin.pool,
      "stock settings B"
    );
    loginRole = `polaris_stock_settings_gate_${randomUUID().replaceAll("-", "")}`;
    const loginPassword = randomBytes(24).toString("hex");
    await admin.pool.query(
      `CREATE ROLE "${loginRole}" WITH LOGIN INHERIT PASSWORD '${loginPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`
    );
    await admin.pool.query(`GRANT "${runtimeRole}" TO "${loginRole}"`);
    const runtimeUrl = temporaryRuntimeUrl(adminUrl, loginRole, loginPassword);
    const runtimeDatabase = createDatabase(runtimeUrl, { maxConnections: 4 });
    runtime = runtimeDatabase;
    const { db } = runtimeDatabase;
    const as = <T>(
      tenant: TenantFixture,
      operation: (
        transaction: TenantRequestTransaction,
        identity: TenantRequestIdentity
      ) => Promise<T>,
      capability = MANAGE
    ) => withTenantAs(db, tenant, capability, operation);
    const read = (tenant: TenantFixture) =>
      as(tenant, (tx, identity) => readStockSettings(tx, identity));
    const save = (tenant: TenantFixture, lowStockThreshold: number | null) =>
      as(tenant, (tx, identity) =>
        saveStockSettings(tx, identity, {
          lowStockThreshold,
          requestId: randomUUID(),
        })
      );
    const stored = async (tenant: TenantFixture) =>
      (
        await admin.pool.query<{ low_stock_threshold: number | null }>(
          "SELECT low_stock_threshold FROM public.organizations WHERE id = $1",
          [tenant.organizationId]
        )
      ).rows[0]?.low_stock_threshold;
    const events = async (tenant: TenantFixture) =>
      (
        await admin.pool.query<{
          actor_user_id: string;
          entity_id: string;
          entity_type: string;
          event_class: string;
        }>(
          `SELECT actor_user_id, entity_id, entity_type, event_class FROM public.tenant_audit_event
           WHERE organization_id = $1 AND event_type = $2 ORDER BY created_at, id`,
          [tenant.organizationId, AUDIT_TYPE]
        )
      ).rows;

    assert.deepEqual(await read(tenantA), { lowStockThreshold: null });
    assert.deepEqual(await read(tenantB), { lowStockThreshold: null });
    tests.push("a store that never set the limit reads it off (null)");

    await inOrder(accepted, async (value) => {
      const result = await save(tenantA, value);
      assert.equal(result.lowStockThreshold, value, `saves ${String(value)}`);
      assert.deepEqual(await read(tenantA), { lowStockThreshold: value });
      assert.equal(await stored(tenantA), value);
    });
    tests.push("it saves and reads back empty (null), 1 and 9999");

    await save(tenantA, null);
    await inOrder(refused, (value) =>
      assert.rejects(
        () => save(tenantA, value as number),
        (error: unknown) => error instanceof InvalidStockSettingsError,
        `refuses ${String(value)} in the repository`
      )
    );
    assert.equal(await stored(tenantA), null);
    tests.push(
      "the repository refuses 0, 10000, -1, 1.5, text, NaN and a missing value, and stores nothing"
    );

    await inOrder([0, 10_000, -1], async (value) => {
      await expectSqlState(
        () =>
          admin.pool.query(
            "UPDATE public.organizations SET low_stock_threshold = $2 WHERE id = $1",
            [tenantA.organizationId, value]
          ),
        "23514",
        `the CHECK refuses ${value} even for the database owner`,
        CHECK_NAME
      );
      await expectSqlState(
        () =>
          withRuntimeSqlContext(runtimeUrl, tenantA, (client) =>
            client.query(
              "UPDATE public.organizations SET low_stock_threshold = $2 WHERE id = $1",
              [tenantA.organizationId, value]
            )
          ),
        "23514",
        `the CHECK refuses ${value} for the runtime`,
        CHECK_NAME
      );
    });
    assert.equal(await stored(tenantA), null);
    tests.push(
      "the CHECK of 1 to 9999 refuses 0, 10000 and -1 in the table itself"
    );

    await save(tenantA, 5);
    assert.deepEqual(await read(tenantB), { lowStockThreshold: null });
    await save(tenantB, 7);
    assert.deepEqual(await read(tenantA), { lowStockThreshold: 5 });
    assert.deepEqual(await read(tenantB), { lowStockThreshold: 7 });
    tests.push(
      "saving in store A does not change store B, and the other way round"
    );

    await assert.rejects(
      () =>
        withAuthorizedTenantTransaction(
          db,
          {
            authenticatedUserId: tenantA.userId,
            capability: MANAGE,
            requestedOrganizationId: tenantB.organizationId,
            requireLegalAcceptance: false,
          },
          (tx, identity) =>
            saveStockSettings(tx, identity, { lowStockThreshold: 1 })
        ),
      (error: unknown) => error instanceof TenantAuthorizationError,
      "the user of A cannot ask for the store B"
    );
    assert.equal(await stored(tenantB), 7);
    tests.push(
      "a request that names another store's id is refused by the membership, and the other store keeps its value"
    );

    const rowsChanged = await withRuntimeSqlContext(
      runtimeUrl,
      tenantA,
      (client) =>
        client.query(
          "UPDATE public.organizations SET low_stock_threshold = 9 WHERE id = $1",
          [tenantB.organizationId]
        )
    );
    assert.equal(rowsChanged.rowCount, 0, "row security hides the other store");
    assert.equal(await stored(tenantB), 7);
    tests.push(
      "row security leaves the runtime no row of another store to update"
    );

    const seenByOwner = await admin.pool.query(
      "SELECT 1 FROM public.organizations WHERE id = $1",
      [tenantA.organizationId]
    );
    assert.equal(
      seenByOwner.rowCount,
      1,
      "the owner connection must skip row security for the next case"
    );
    // the owner connection skips row security, so only the repository's own filter keeps B out of A's save
    const ownerDatabase = createDatabase(adminUrl, { maxConnections: 1 });
    try {
      const identityA = {
        capability: MANAGE,
        organizationId: tenantA.organizationId,
        role: "owner",
        userId: tenantA.userId,
      } as TenantRequestIdentity;
      const before = await stored(tenantB);
      await ownerDatabase.db.transaction((tx) =>
        saveStockSettings(
          tx as unknown as TenantRequestTransaction,
          identityA,
          {
            lowStockThreshold: 3,
          }
        )
      );
      assert.equal(await stored(tenantA), 3);
      assert.equal(
        await stored(tenantB),
        before,
        "the save filters by the identity's store"
      );
    } finally {
      await ownerDatabase.pool.end();
    }
    tests.push(
      "with row security out of the way the save still changes only the store of the identity"
    );

    const readerDatabase = createDatabase(adminUrl, { maxConnections: 1 });
    try {
      const identityOf = (tenant: TenantFixture) =>
        ({
          capability: MANAGE,
          organizationId: tenant.organizationId,
          role: "owner",
          userId: tenant.userId,
        }) as TenantRequestIdentity;
      const limitA = await stored(tenantA);
      const limitB = await stored(tenantB);
      assert.notEqual(limitA, null);
      assert.notEqual(limitB, null);
      assert.notEqual(limitA, limitB, "the two stores need different limits");
      const readAsOwner = (tenant: TenantFixture) =>
        readerDatabase.db.transaction((tx) =>
          readStockSettings(
            tx as unknown as TenantRequestTransaction,
            identityOf(tenant)
          )
        );
      assert.deepEqual(
        await readAsOwner(tenantA),
        { lowStockThreshold: limitA },
        "the read filters by the identity's store (A)"
      );
      assert.deepEqual(
        await readAsOwner(tenantB),
        { lowStockThreshold: limitB },
        "the read filters by the identity's store (B)"
      );
    } finally {
      await readerDatabase.pool.end();
    }
    tests.push(
      "with row security out of the way the read still answers the limit of the store of the identity"
    );

    const privileges = await admin.pool.query<{
      name_update: boolean;
      table_update: boolean;
      threshold_update: boolean;
      updated_at_update: boolean;
      status_update: boolean;
      threshold_select_export: boolean;
    }>(
      `SELECT has_table_privilege($1, 'public.organizations', 'UPDATE') AS table_update,
              has_column_privilege($1, 'public.organizations', 'low_stock_threshold', 'UPDATE') AS threshold_update,
              has_column_privilege($1, 'public.organizations', 'updated_at', 'UPDATE') AS updated_at_update,
              has_column_privilege($1, 'public.organizations', 'name', 'UPDATE') AS name_update,
              has_column_privilege($1, 'public.organizations', 'status', 'UPDATE') AS status_update,
              has_column_privilege('polaris_closed_export_reader', 'public.organizations', 'low_stock_threshold', 'SELECT') AS threshold_select_export`,
      [runtimeRole]
    );
    assert.deepEqual(privileges.rows[0], {
      name_update: false,
      status_update: false,
      table_update: false,
      threshold_select_export: true,
      threshold_update: true,
      updated_at_update: true,
    });
    tests.push(
      "the runtime may update only the limit and updated_at of an organization, and the export reader may select the limit"
    );

    const policy = await admin.pool.query<{
      using_expression: string;
      with_check: string;
    }>(
      `SELECT qual AS using_expression, with_check FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'organizations' AND policyname = 'organizations_active_tenant_update'
         AND cmd = 'UPDATE' AND roles = ARRAY[$1]::name[]`,
      [runtimeRole]
    );
    assert.equal(policy.rows.length, 1);
    for (const expression of [
      policy.rows[0]?.using_expression,
      policy.rows[0]?.with_check,
    ]) {
      assert.ok(expression?.includes("app.organization_id"));
      assert.ok(expression?.includes("active"));
      assert.ok(expression?.includes("memberships"));
    }
    tests.push(
      "the update policy is the request's own active store with an active member"
    );

    const memberless = {
      organizationId: tenantA.organizationId,
      userId: randomUUID(),
    };
    const withoutMembership = await withRuntimeSqlContext(
      runtimeUrl,
      memberless,
      (client) =>
        client.query(
          "UPDATE public.organizations SET low_stock_threshold = 9 WHERE id = $1",
          [tenantA.organizationId]
        )
    );
    assert.equal(
      withoutMembership.rowCount,
      0,
      "a user with no membership in the store updates nothing"
    );
    const tenantC: TenantFixture = await createTenantFixture(
      admin.pool,
      "stock settings C"
    );
    await admin.pool.query(
      "UPDATE public.organizations SET status = 'suspended' WHERE id = $1",
      [tenantC.organizationId]
    );
    const inactiveStore = await withRuntimeSqlContext(
      runtimeUrl,
      tenantC,
      (client) =>
        client.query(
          "UPDATE public.organizations SET low_stock_threshold = 9 WHERE id = $1",
          [tenantC.organizationId]
        )
    );
    assert.equal(
      inactiveStore.rowCount,
      0,
      "a store that is not active updates nothing"
    );
    assert.equal(await stored(tenantC), null);
    assert.equal(await stored(tenantA), 3);
    tests.push(
      "the update policy refuses, by behavior, a user with no membership in the store and a store that is not active"
    );

    await save(tenantB, 3);
    let firstHoldsTheLock: () => void = () => undefined;
    const firstSaved = new Promise<void>((resolve) => {
      firstHoldsTheLock = resolve;
    });
    const first = as(tenantB, async (tx, current) => {
      const result = await saveStockSettings(tx, current, {
        lowStockThreshold: 5,
      });
      firstHoldsTheLock();
      await tx.execute(sql`SELECT pg_sleep(0.5)`);
      return result;
    });
    await firstSaved;
    const second = await save(tenantB, 3);
    await first;
    assert.equal(
      second.changed,
      true,
      "the second save waited and then compared with 5"
    );
    assert.equal(await stored(tenantB), 3);
    tests.push(
      "two saves at once of the same store: the later one waits for the row and compares with what the first committed"
    );

    const updatedBefore = (
      await admin.pool.query<{ updated_at: Date }>(
        "SELECT updated_at FROM public.organizations WHERE id = $1",
        [tenantB.organizationId]
      )
    ).rows[0]?.updated_at;
    assert.ok(updatedBefore);
    await save(tenantB, 8);
    const updatedAfter = (
      await admin.pool.query<{ updated_at: Date }>(
        "SELECT updated_at FROM public.organizations WHERE id = $1",
        [tenantB.organizationId]
      )
    ).rows[0]?.updated_at;
    assert.ok(updatedAfter && updatedAfter > updatedBefore);
    tests.push("a change moves updated_at");

    const auditedBefore = (await events(tenantB)).length;
    const unchanged = await save(tenantB, 8);
    assert.equal(unchanged.changed, false);
    assert.equal((await events(tenantB)).length, auditedBefore);
    await save(tenantB, null);
    const recorded = await events(tenantB);
    assert.equal(recorded.length, auditedBefore + 1);
    for (const event of recorded) {
      assert.deepEqual(event, {
        actor_user_id: tenantB.userId,
        entity_id: tenantB.organizationId,
        entity_type: "organization",
        event_class: "operational",
      });
    }
    const columns = await admin.pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'tenant_audit_event' ORDER BY column_name`
    );
    assert.deepEqual(
      columns.rows
        .map((row) => row.column_name)
        .filter(
          (name) =>
            name.includes("payload") ||
            name.includes("detail") ||
            name.includes("snapshot")
        ),
      []
    );
    tests.push(
      "each change leaves one operational audit event with the actor and the store, a repeated value leaves none, and the table holds no payload"
    );

    console.log(`gate-note: stock-settings: ${tests.length} cases passed`);
    console.log(
      JSON.stringify(
        {
          branch,
          database: serverRow.database_name,
          serverVersion: serverRow.server_version,
          status: "passed",
          tests,
        },
        null,
        2
      )
    );
  } finally {
    if (runtime) {
      await runtime.pool.end();
    }
    if (loginRole) {
      await admin.pool.query(`DROP ROLE IF EXISTS "${loginRole}"`);
    }
    await admin.pool.end();
  }
}

run().catch((error: unknown) => {
  console.error(
    `Stock settings PostgreSQL gate failed (${redactedFailure(error)})`
  );
  process.exitCode = 1;
});
