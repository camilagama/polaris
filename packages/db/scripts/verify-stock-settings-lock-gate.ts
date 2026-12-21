import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createDatabase } from "../src/client";
import { saveStockSettings } from "../src/stock-settings-repository";
import { sqlState } from "./gate-errors";
import { inRolledBackTransaction, rollbackAndRelease } from "./gate-roles";
import {
  createTenantFixture,
  disposableHostPattern,
  gateBranchPattern,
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
 * The save of the store's low-stock limit must not hold back the writes of the same store: a sale, a movement or an
 * audit event is an insert with a foreign key to `organizations`, which takes FOR KEY SHARE on the store's row. The save
 * locks that row FOR NO KEY UPDATE, which does not conflict with it; FOR UPDATE would, and every write of the store
 * would wait for the save to commit. The control case holds FOR UPDATE and proves the probe notices a wait.
 */
const expectedDatabase =
  process.env.POLARIS_GATE_DATABASE ??
  process.env.POLARIS_SALES_GATE_DATABASE ??
  "neondb";

const MANAGE = "organization:manage";
const LOCK_NOT_AVAILABLE = "55P03";
const PROBE_TIMEOUT = "500ms";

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
    tests.push("disposable direct connection is PostgreSQL 18");

    const tenant: TenantFixture = await createTenantFixture(
      admin.pool,
      "stock settings lock"
    );
    loginRole = `polaris_stock_lock_gate_${randomUUID().replaceAll("-", "")}`;
    const loginPassword = randomBytes(24).toString("hex");
    await admin.pool.query(
      `CREATE ROLE "${loginRole}" WITH LOGIN INHERIT PASSWORD '${loginPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`
    );
    await admin.pool.query(`GRANT "${runtimeRole}" TO "${loginRole}"`);
    const runtimeUrl = temporaryRuntimeUrl(adminUrl, loginRole, loginPassword);
    const runtimeDatabase = createDatabase(runtimeUrl, { maxConnections: 2 });
    runtime = runtimeDatabase;

    /** An insert with a foreign key to the store, on its own connection, that gives up instead of waiting. */
    const insertWithForeignKey = (name: string) =>
      withRuntimeSqlContext(runtimeUrl, tenant, async (client) => {
        await client.query(`SET LOCAL lock_timeout = '${PROBE_TIMEOUT}'`);
        await client.query(
          "INSERT INTO public.categories (organization_id, name) VALUES ($1, $2)",
          [tenant.organizationId, name]
        );
      });

    let probeDuringSave: unknown = "not run";
    const saved = await withTenantAs(
      runtimeDatabase.db,
      tenant,
      MANAGE,
      async (tx, identity) => {
        const result = await saveStockSettings(tx, identity, {
          lowStockThreshold: 4,
        });
        probeDuringSave = await insertWithForeignKey("during the save").then(
          () => "inserted",
          (error: unknown) => error
        );
        return result;
      }
    );
    assert.equal(saved.changed, true);
    assert.equal(
      probeDuringSave,
      "inserted",
      `an insert with a foreign key to the store does not wait for the save (${
        probeDuringSave instanceof Error
          ? `${sqlState(probeDuringSave) ?? "no state"}: ${probeDuringSave.message}`
          : "unexpected"
      })`
    );
    tests.push(
      "with a save of the limit open and not committed, an insert with a foreign key to the same store runs without waiting"
    );

    const holder = await admin.pool.connect();
    let controlOutcome: unknown = "not run";
    try {
      await inRolledBackTransaction(holder, async () => {
        await holder.query(
          "SELECT 1 FROM public.organizations WHERE id = $1 FOR UPDATE",
          [tenant.organizationId]
        );
        controlOutcome = await insertWithForeignKey("during FOR UPDATE").then(
          () => "inserted",
          (error: unknown) => error
        );
      });
    } finally {
      await rollbackAndRelease(holder);
    }
    assert.equal(
      sqlState(controlOutcome),
      LOCK_NOT_AVAILABLE,
      "the same insert does wait for a FOR UPDATE of the store's row, so the probe notices a wait"
    );
    tests.push(
      "control: a FOR UPDATE on the store's row makes the same insert hit its lock timeout (55P03)"
    );

    const second = await withTenantAs(
      runtimeDatabase.db,
      tenant,
      MANAGE,
      (tx, identity) =>
        saveStockSettings(tx, identity, { lowStockThreshold: 4 })
    );
    assert.equal(second.changed, false);
    tests.push("the save still reads the committed value after the probes");

    assert.equal(tests.length, 4);
    console.log(`gate-note: stock-settings-lock: ${tests.length} cases passed`);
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
    `Stock settings lock PostgreSQL gate failed (${redactedFailure(error)})`
  );
  process.exitCode = 1;
});
