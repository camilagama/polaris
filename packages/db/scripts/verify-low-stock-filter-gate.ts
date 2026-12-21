import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createDatabase } from "../src/client";
import {
  type InventoryBalanceEntry,
  type ListInventoryBalancesOptions,
  listInventoryBalances,
} from "../src/inventory-repository";
import { archiveProduct, createProduct } from "../src/product-repository";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "../src/tenant-transaction";
import {
  confirmPlainSale,
  createSellableProduct,
  createTenantFixture,
  disposableHostPattern,
  gateBranchPattern,
  journalMigrationCount,
  poolerPattern,
  redactedFailure,
  requiredEnvironment,
  runtimeRole,
  type TenantFixture,
  temporaryRuntimeUrl,
  withTenantAs,
} from "./sales-gate-support";

/**
 * The "low" filter of the balance listing on a real PostgreSQL 18: a balance above zero and at most the limit of the
 * store that asked (inclusive), an empty list when the store has no limit, never the limit of another store, the same
 * order and cursor as the other filters across pages, and archived products only when asked for.
 */
const expectedDatabase =
  process.env.POLARIS_GATE_DATABASE ??
  process.env.POLARIS_SALES_GATE_DATABASE ??
  "neondb";

const LIMIT_A = 3;
const LIMIT_B = 10;
const READ = "inventory:read";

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

    const tenantA: TenantFixture = await createTenantFixture(
      admin.pool,
      "low stock A"
    );
    const tenantB: TenantFixture = await createTenantFixture(
      admin.pool,
      "low stock B"
    );
    loginRole = `polaris_low_stock_gate_${randomUUID().replaceAll("-", "")}`;
    const loginPassword = randomBytes(24).toString("hex");
    await admin.pool.query(
      `CREATE ROLE "${loginRole}" WITH LOGIN INHERIT PASSWORD '${loginPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`
    );
    await admin.pool.query(`GRANT "${runtimeRole}" TO "${loginRole}"`);
    const runtimeDatabase = createDatabase(
      temporaryRuntimeUrl(adminUrl, loginRole, loginPassword),
      { maxConnections: 4 }
    );
    runtime = runtimeDatabase;
    const gateRuntime = { adminPool: admin.pool, db: runtimeDatabase.db };

    const setLimit = (tenant: TenantFixture, limit: number | null) =>
      admin.pool.query(
        "UPDATE public.organizations SET low_stock_threshold = $2 WHERE id = $1",
        [tenant.organizationId, limit]
      );
    const list = (
      tenant: TenantFixture,
      options: ListInventoryBalancesOptions = {}
    ) =>
      withTenantAs(
        runtimeDatabase.db,
        tenant,
        READ,
        (
          transaction: TenantRequestTransaction,
          identity: TenantRequestIdentity
        ) => listInventoryBalances(transaction, identity, options)
      );
    const names = (entries: InventoryBalanceEntry[]) =>
      entries.map((entry) => entry.productName);
    const quantities = (entries: InventoryBalanceEntry[]) =>
      entries.map((entry) => entry.quantity);

    // Store A, ordered by name: 01 has no balance row, 02 sold out (a row at zero), then 1, 3, 4, 2, 1, 3, 12 and an
    // archived product with 2 left.
    const stockA: [string, number][] = [
      ["A03 um", 1],
      ["A04 tres", 3],
      ["A05 quatro", 4],
      ["A06 dois", 2],
      ["A07 um", 1],
      ["A08 tres", 3],
      ["A09 doze", 12],
    ];
    await withTenantAs(
      runtimeDatabase.db,
      tenantA,
      "product:create",
      (transaction, identity) =>
        createProduct(transaction, identity, {
          name: "Produto A01 sem linha de saldo",
          requestId: randomUUID(),
        })
    );
    const soldOut = await createSellableProduct(
      gateRuntime,
      tenantA,
      "A02 zerado",
      { cost: "5.00", quantity: 2 }
    );
    await confirmPlainSale(gateRuntime, tenantA, [
      { quantity: 2, variantId: soldOut.variantId },
    ]);
    await inOrder(stockA, async ([label, quantity]) => {
      await createSellableProduct(gateRuntime, tenantA, label, {
        cost: "5.00",
        quantity,
      });
    });
    const archived = await createSellableProduct(
      gateRuntime,
      tenantA,
      "A10 arquivado",
      { cost: "5.00", quantity: 2 }
    );
    await withTenantAs(
      runtimeDatabase.db,
      tenantA,
      "product:update",
      (transaction, identity) =>
        archiveProduct(transaction, identity, {
          expectedVersion: archived.version,
          id: archived.productId,
        })
    );

    // Store B: another limit and its own balances (5 is low there, 12 is not, 4 would be low only with B's limit in A).
    const stockB: [string, number][] = [
      ["B1 cinco", 5],
      ["B2 doze", 12],
      ["B3 dez", 10],
    ];
    await inOrder(stockB, async ([label, quantity]) => {
      await createSellableProduct(gateRuntime, tenantB, label, {
        cost: "5.00",
        quantity,
      });
    });

    await setLimit(tenantA, LIMIT_A);
    await setLimit(tenantB, LIMIT_B);

    const low = await list(tenantA, { limit: 100, stock: "low" });
    assert.deepEqual(
      quantities(low.entries),
      [1, 3, 2, 1, 3],
      "balances 1 and 3 are low, 2 as well; 0 and 4 and 12 are not"
    );
    assert.deepEqual(names(low.entries), [
      "Produto A03 um",
      "Produto A04 tres",
      "Produto A06 dois",
      "Produto A07 um",
      "Produto A08 tres",
    ]);
    assert.equal(low.nextCursor, null);
    tests.push(
      "limit 3 over balances 0 (no row), 0 (sold out), 1, 3, 4, 2, 1, 3, 12: only 1, 3, 2, 1, 3 come back, in the order of the name (AC-CF3-1)"
    );

    const withoutRow = await list(tenantA, {
      limit: 100,
      query: "A01",
      stock: "low",
    });
    const zeroRow = await list(tenantA, {
      limit: 100,
      query: "A02",
      stock: "low",
    });
    assert.deepEqual([withoutRow.entries, zeroRow.entries], [[], []]);
    assert.deepEqual(
      quantities(
        (await list(tenantA, { limit: 100, query: "A04", stock: "low" }))
          .entries
      ),
      [LIMIT_A],
      "the balance equal to the limit is low"
    );
    tests.push(
      "a balance of zero (with or without a balance row) is never low and a balance equal to the limit is"
    );

    await setLimit(tenantA, null);
    assert.deepEqual(
      (await list(tenantA, { limit: 100, stock: "low" })).entries,
      []
    );
    assert.equal(
      (
        await list(tenantA, {
          includeArchived: true,
          limit: 100,
          stock: "low",
        })
      ).entries.length,
      0
    );
    tests.push(
      "with the limit off (null) the low list is empty for every page size, never the whole list (AC-CF3-1)"
    );
    await setLimit(tenantA, LIMIT_A);

    const allBefore = await list(tenantA, { limit: 100 });
    const withStock = await list(tenantA, { limit: 100, stock: "with_stock" });
    const withoutStock = await list(tenantA, {
      limit: 100,
      stock: "without_stock",
    });
    assert.deepEqual(
      quantities(withStock.entries),
      [1, 3, 4, 2, 1, 3, 12],
      "with_stock keeps every balance above zero, whatever the limit"
    );
    assert.deepEqual(
      names(withoutStock.entries),
      ["Produto A01 sem linha de saldo", "Produto A02 zerado"],
      "without_stock keeps the two zeros"
    );
    assert.equal(allBefore.entries.length, 9);
    tests.push(
      "with_stock and without_stock answer as before, independent of the limit (AC-CF3-2)"
    );

    const lowB = await list(tenantB, { limit: 100, stock: "low" });
    assert.deepEqual(
      names(lowB.entries),
      ["Produto B1 cinco", "Produto B3 dez"],
      "store B reads its own limit of 10: 5 and 10 are low, 12 is not"
    );
    assert.deepEqual(
      quantities((await list(tenantA, { limit: 100, stock: "low" })).entries),
      [1, 3, 2, 1, 3],
      "store A keeps its limit of 3 while B has 10"
    );
    await setLimit(tenantB, null);
    assert.deepEqual(
      (await list(tenantB, { limit: 100, stock: "low" })).entries,
      []
    );
    assert.equal(
      (await list(tenantA, { limit: 100, stock: "low" })).entries.length,
      5,
      "turning the limit of B off changes nothing for A"
    );
    await setLimit(tenantA, null);
    await setLimit(tenantB, LIMIT_B);
    assert.deepEqual(
      (await list(tenantA, { limit: 100, stock: "low" })).entries,
      [],
      "A with no limit stays empty while B has one"
    );
    assert.deepEqual(
      quantities((await list(tenantB, { limit: 100, stock: "low" })).entries),
      [5, 10]
    );
    await setLimit(tenantA, LIMIT_A);
    tests.push(
      "each store reads only its own limit: 3 against 10, and turning one off does not touch the other (AC-CF3-3)"
    );

    type Page = Awaited<ReturnType<typeof list>>;
    const pagesRead: Page[] = [];
    const walkFrom = async (cursor: string | null): Promise<void> => {
      assert.ok(pagesRead.length < 5, "the walk ends");
      const page = await list(tenantA, { cursor, limit: 2, stock: "low" });
      pagesRead.push(page);
      if (page.nextCursor) {
        await walkFrom(page.nextCursor);
      }
    };
    await walkFrom(null);
    const walked = pagesRead.flatMap((page) => page.entries);
    const pages = pagesRead.length;
    assert.equal(pages, 3, "five low variants make three pages of two");
    assert.deepEqual(
      walked.map((entry) => entry.variantId),
      low.entries.map((entry) => entry.variantId),
      "the pages in a row equal the single page, with no repeat and no gap"
    );
    const orderedAll = allBefore.entries
      .filter((entry) => entry.quantity > 0 && entry.quantity <= LIMIT_A)
      .map((entry) => entry.variantId);
    assert.deepEqual(
      walked.map((entry) => entry.variantId),
      orderedAll,
      "the order is the one of the unfiltered list"
    );
    const firstAll = await list(tenantA, { limit: 4 });
    const afterAll = await list(tenantA, {
      cursor: firstAll.nextCursor,
      limit: 100,
      stock: "low",
    });
    assert.deepEqual(
      names(afterAll.entries),
      ["Produto A06 dois", "Produto A07 um", "Produto A08 tres"],
      "a cursor taken from an unfiltered page continues the low list after that point (the cursor holds no filter)"
    );
    tests.push(
      "three pages of two walk the five low variants in the order of the unfiltered list, with the same cursor (AC-CF3-4)"
    );

    const activeOnly = await list(tenantA, { limit: 100, stock: "low" });
    const withArchived = await list(tenantA, {
      includeArchived: true,
      limit: 100,
      stock: "low",
    });
    assert.ok(!names(activeOnly.entries).includes("Produto A10 arquivado"));
    assert.deepEqual(
      names(withArchived.entries),
      [
        "Produto A03 um",
        "Produto A04 tres",
        "Produto A06 dois",
        "Produto A07 um",
        "Produto A08 tres",
        "Produto A10 arquivado",
      ],
      "an archived product with a low balance is listed only when archived products are asked for"
    );
    tests.push(
      "an archived product stays out of the low list and enters when archived products are included (AC-CF3-5)"
    );

    assert.equal(tests.length, 8);

    const ownerSees = await admin.pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM public.organizations WHERE id = ANY($1::text[])",
      [[tenantA.organizationId, tenantB.organizationId]]
    );
    assert.equal(
      ownerSees.rows[0]?.count,
      "2",
      "the owner connection skips the row security and reads both stores with no store context, so only the WHERE of the subquery keeps them apart"
    );
    const listAsOwner = (
      tenant: TenantFixture,
      options: ListInventoryBalancesOptions
    ) =>
      withTenantAs(
        admin.db,
        tenant,
        READ,
        (
          transaction: TenantRequestTransaction,
          identity: TenantRequestIdentity
        ) => listInventoryBalances(transaction, identity, options)
      );
    const [ownerLowA, ownerLowB] = [
      await listAsOwner(tenantA, { limit: 100, stock: "low" }),
      await listAsOwner(tenantB, { limit: 100, stock: "low" }),
    ];
    assert.deepEqual(
      names(ownerLowA.entries),
      names(low.entries),
      "on the owner connection, which skips the row security, store A still reads only its own limit of 3"
    );
    assert.deepEqual(
      names(ownerLowB.entries),
      ["Produto B1 cinco", "Produto B3 dez"],
      "on the owner connection store B still reads only its own limit of 10"
    );
    tests.push(
      "the owner connection (no row security) with two stores of different limits gives each store only its own: the subquery filters the store by id"
    );
    assert.equal(tests.length, 9);
    console.log(`gate-note: low-stock-filter: ${tests.length} cases passed`);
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
    `Low stock filter PostgreSQL gate failed (${redactedFailure(error)})`
  );
  process.exitCode = 1;
});
