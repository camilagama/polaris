import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createDatabase } from "../src/client";
import {
  archiveProduct,
  configureProductVariants,
  createProduct,
  listProducts,
  type ProductListOptions,
  type ProductListVariant,
  productListVariantsQuery,
  setProductVariantListPrice,
} from "../src/product-repository";
import { recordStatements } from "../src/statement-counter.testing";
import {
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
  withTenant,
  withTenantAs,
} from "./sales-gate-support";

/**
 * `listProducts` asked `withVariants` on a real PostgreSQL 18: the price, the SKU and the option values of each
 * product's variants, for each status, in exactly one more statement however many products there are; never a variant
 * of another store, even on a connection that skips the row security; and nothing at all when it is not asked.
 */
const expectedDatabase =
  process.env.POLARIS_GATE_DATABASE ??
  process.env.POLARIS_SALES_GATE_DATABASE ??
  "neondb";
const READS_VARIANTS = /from "product_variants"/i;

async function run() {
  assert.match(
    requiredEnvironment("POLARIS_SALES_GATE_BRANCH"),
    gateBranchPattern
  );
  const adminUrl = requiredEnvironment("POLARIS_SALES_GATE_DATABASE_URL");
  const { hostname } = new URL(adminUrl);
  assert.match(hostname, disposableHostPattern);
  assert.doesNotMatch(hostname, poolerPattern);

  const admin = createDatabase(adminUrl, { maxConnections: 2 });
  let runtime: ReturnType<typeof createDatabase> | undefined;
  let loginRole: string | undefined;
  const tests: string[] = [];

  try {
    const server = await admin.pool.query<{ database_name: string }>(
      "SELECT current_database() AS database_name"
    );
    assert.equal(server.rows[0]?.database_name, expectedDatabase);
    const migrations = await admin.pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM drizzle.__drizzle_migrations"
    );
    assert.equal(Number(migrations.rows[0]?.count), journalMigrationCount());

    const tenantA = await createTenantFixture(admin.pool, "list variants A");
    const tenantB = await createTenantFixture(admin.pool, "list variants B");
    loginRole = `polaris_list_variants_gate_${randomUUID().replaceAll("-", "")}`;
    const loginPassword = randomBytes(24).toString("hex");
    await admin.pool.query(
      `CREATE ROLE "${loginRole}" WITH LOGIN INHERIT PASSWORD '${loginPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`
    );
    await admin.pool.query(`GRANT "${runtimeRole}" TO "${loginRole}"`);
    const runtimeDatabase = createDatabase(
      temporaryRuntimeUrl(adminUrl, loginRole, loginPassword),
      { maxConnections: 2 }
    );
    runtime = runtimeDatabase;
    const { db } = runtimeDatabase;

    const create = (
      tenant: TenantFixture,
      name: string,
      extra: { listPrice?: string; sku?: string } = {}
    ) =>
      withTenantAs(db, tenant, "product:create", (transaction, identity) =>
        createProduct(transaction, identity, {
          name,
          requestId: randomUUID(),
          ...extra,
        })
      );
    const list = (
      tenant: TenantFixture,
      options: ProductListOptions,
      database = db
    ) =>
      withTenant(database, tenant, (transaction, identity) =>
        listProducts(transaction, identity, options)
      );
    const variantsByName = async (
      tenant: TenantFixture,
      status: NonNullable<ProductListOptions["status"]>,
      database = db
    ): Promise<Record<string, ProductListVariant[] | undefined>> =>
      Object.fromEntries(
        (await list(tenant, { status, withVariants: true }, database)).map(
          (row) => [row.name, row.variants]
        )
      );

    await create(tenantA, "A1 um preco", { listPrice: "49.9", sku: "UM-1" });
    await create(tenantA, "A2 sem preco");
    const shirt = await create(tenantA, "A3 camiseta", { listPrice: "49.90" });
    const configured = await withTenantAs(
      db,
      tenantA,
      "product:update",
      (transaction, identity) =>
        configureProductVariants(transaction, identity, {
          expectedVersion: shirt.version,
          id: shirt.id,
          options: [
            { name: "size", values: ["M", "G"] },
            { name: "color", values: ["Preta", "Azul"] },
          ],
          requestId: randomUUID(),
          variants: [
            { values: { color: "Preta", size: "M" } },
            { values: { color: "Azul", size: "G" } },
          ],
        })
    );
    const [, second] = configured.configuration.variants;
    assert.ok(second);
    await withTenantAs(db, tenantA, "product:update", (transaction, identity) =>
      setProductVariantListPrice(transaction, identity, {
        expectedVersion: configured.product.version,
        id: shirt.id,
        listPrice: "79.90",
        requestId: randomUUID(),
        variantId: second.id,
      })
    );
    const old = await create(tenantA, "A4 arquivado", { listPrice: "10.00" });
    await withTenantAs(db, tenantA, "product:update", (transaction, identity) =>
      archiveProduct(transaction, identity, {
        expectedVersion: old.version,
        id: old.id,
      })
    );
    await create(tenantB, "B1 de outra loja", {
      listPrice: "999.00",
      sku: "SO-DE-B",
    });
    const foreign = await create(tenantB, "B2 com opcao");
    await withTenantAs(db, tenantB, "product:update", (transaction, identity) =>
      configureProductVariants(transaction, identity, {
        expectedVersion: foreign.version,
        id: foreign.id,
        options: [{ name: "color", values: ["Cor de B"] }],
        requestId: randomUUID(),
        variants: [{ values: { color: "Cor de B" } }],
      })
    );

    const optionOrder = configured.configuration.variants.map((variant) =>
      variant.values.map((value) => value.optionValueName)
    );
    assert.deepEqual(await variantsByName(tenantA, "active"), {
      "A1 um preco": [{ listPrice: "49.90", sku: "UM-1", values: [] }],
      "A2 sem preco": [{ listPrice: null, sku: null, values: [] }],
      "A3 camiseta": [
        { listPrice: "49.90", sku: null, values: optionOrder[0] },
        { listPrice: "79.90", sku: null, values: optionOrder[1] },
      ],
    });
    assert.equal(optionOrder[0]?.length, 2);
    tests.push(
      "the active list carries the price with two decimals, the SKU and the option values in the order the product's own page uses"
    );

    assert.deepEqual(await variantsByName(tenantA, "archived"), {
      "A4 arquivado": [{ listPrice: "10.00", sku: null, values: [] }],
    });
    tests.push("the archived list carries the variants of its own products");

    assert.deepEqual(await variantsByName(tenantB, "all"), {
      "B1 de outra loja": [{ listPrice: "999.00", sku: "SO-DE-B", values: [] }],
      "B2 com opcao": [{ listPrice: null, sku: null, values: ["Cor de B"] }],
    });
    const asOwner = await variantsByName(tenantA, "all", admin.db);
    assert.deepEqual(Object.keys(asOwner).sort(), [
      "A1 um preco",
      "A2 sem preco",
      "A3 camiseta",
      "A4 arquivado",
    ]);
    tests.push("under row security each store reads only its own variants");

    // the list drops a variant whose product it did not read, so the query itself is asked, without row security
    const productsRead = async (
      status: NonNullable<ProductListOptions["status"]>
    ) =>
      new Set(
        (
          await withTenant(admin.db, tenantA, (transaction, identity) =>
            productListVariantsQuery(transaction, identity, { status })
          )
        ).map((row) => row.productId)
      );
    const readByA = await productsRead("all");
    assert.equal(readByA.size, 4);
    assert.equal(readByA.has(foreign.id), false);
    assert.deepEqual(await productsRead("archived"), new Set([old.id]));
    const activeByA = await productsRead("active");
    assert.equal(activeByA.size, 3);
    assert.equal(activeByA.has(old.id), false);
    tests.push(
      "on the owner connection, which skips the row security, the query of the variants reads only those of the asking store and of the asked status"
    );

    const plain = await list(tenantA, { status: "all" });
    assert.ok(plain.every((row) => !("variants" in row)));
    tests.push("without withVariants no product has the key");

    const statementsOf = async (options: ProductListOptions) => {
      const recorder = recordStatements();
      try {
        await list(tenantA, options);
      } finally {
        recorder.stop();
      }
      return recorder.statements.map((statement) => statement.text);
    };
    const without = await statementsOf({ status: "active" });
    const withVariants = await statementsOf({
      status: "active",
      withVariants: true,
    });
    assert.equal(without.filter((text) => READS_VARIANTS.test(text)).length, 0);
    assert.equal(
      withVariants.filter((text) => READS_VARIANTS.test(text)).length,
      1
    );
    assert.equal(withVariants.length, without.length + 1);
    tests.push(
      "three products cost exactly one more statement than the list without variants, never one per product"
    );

    assert.equal(tests.length, 6);
    console.log(`gate-note: ${tests.length} cases passed`);
    console.log(JSON.stringify({ status: "passed", tests }, null, 2));
  } finally {
    await runtime?.pool.end();
    if (loginRole) {
      await admin.pool.query(`DROP ROLE IF EXISTS "${loginRole}"`);
    }
    await admin.pool.end();
  }
}

run().catch((error: unknown) => {
  console.error(redactedFailure(error));
  process.exitCode = 1;
});
