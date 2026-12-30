// biome-ignore-all lint/performance/noAwaitInLoops: a gate runs its probes strictly one at a time, for a clear failure
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import {
  type BootstrapCollection,
  readBootstrapPage,
} from "@polaris/db/bootstrap-repository";
import { createDatabase } from "@polaris/db/client";
import { createCustomer } from "@polaris/db/customer-repository";
import {
  type ListInventoryBalancesOptions,
  listInventoryBalances,
} from "@polaris/db/inventory-repository";
import {
  archiveProduct,
  configureProductVariants,
  createProduct,
} from "@polaris/db/product-repository";
import { changeSaleCustomerLink } from "@polaris/db/sale-customer-link-repository";
import {
  listSales,
  type SaleListOptions,
} from "@polaris/db/sale-query-repository";
import { readFoldedCharacters } from "../../../packages/db/scripts/folded-characters";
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
  type TenantFixture,
  temporaryRuntimeUrl,
  withTenantAs,
} from "../../../packages/db/scripts/sales-gate-support";
import { foldText } from "../src/lib/fold-text";
import {
  filterLocalStockEntries,
  localStockEntries,
} from "../src/offline/local-stock-entries";

/**
 * The searches of the Estoque, the Vender and the Histórico on a real PostgreSQL 18, through the repositories the
 * handlers run: accents and case do not matter on either side, every typed word has to be found (in the name, the SKU
 * or an option value of the variant; in the label of one same sale item), `%`, `_` and `\` are literal, and the store,
 * the filters, the order and the cursor stay as they were. It lives in apps/web because the device's own search
 * (`foldText`, `filterLocalStockEntries`) is the reference: the same text has to find the same variants with and
 * without connection.
 */
const expectedDatabase =
  process.env.POLARIS_GATE_DATABASE ??
  process.env.POLARIS_SALES_GATE_DATABASE ??
  "neondb";
const runtimeRole = "polaris_pr11_runtime";

/** Latin, its combining marks, the Vietnamese and other precomposed letters, and general punctuation. */
const FOLDED_RANGES: readonly [number, number][] = [
  [0x20, 0x3_6f],
  [0x1e_00, 0x1e_ff],
  [0x20_10, 0x20_27],
];

async function run() {
  const branch = requiredEnvironment("POLARIS_SALES_GATE_BRANCH");
  assert.match(branch, gateBranchPattern);
  const adminUrl = requiredEnvironment("POLARIS_SALES_GATE_DATABASE_URL");
  const parsedAdminUrl = new URL(adminUrl);
  assert.match(parsedAdminUrl.hostname, disposableHostPattern);
  assert.doesNotMatch(parsedAdminUrl.hostname, poolerPattern);

  const admin = createDatabase(adminUrl, { maxConnections: 2 });
  let loginRole: string | undefined;
  let notes = 0;
  try {
    const server = await admin.pool.query<{
      database_name: string;
      server_version_num: string;
    }>(
      "SELECT current_database() AS database_name, current_setting('server_version_num') AS server_version_num"
    );
    const [serverRow] = server.rows;
    assert.ok(serverRow);
    assert.equal(serverRow.database_name, expectedDatabase);
    assert.ok(Number(serverRow.server_version_num) >= 180_000);
    const migrations = await admin.pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM drizzle.__drizzle_migrations"
    );
    assert.equal(Number(migrations.rows[0]?.count), journalMigrationCount());

    loginRole = `polaris_text_search_${randomUUID().replaceAll("-", "")}`;
    const loginPassword = randomBytes(24).toString("hex");
    await admin.pool.query(
      `CREATE ROLE "${loginRole}" WITH LOGIN INHERIT PASSWORD '${loginPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`
    );
    await admin.pool.query(`GRANT "${runtimeRole}" TO "${loginRole}"`);
    const database = createDatabase(
      temporaryRuntimeUrl(adminUrl, loginRole, loginPassword),
      { maxConnections: 2 }
    );

    try {
      const rt = { adminPool: admin.pool, db: database.db };
      const store = await createTenantFixture(admin.pool, "text search A");
      const otherStore = await createTenantFixture(admin.pool, "text search B");

      // ------------------------------------------------ the folding, against the device's
      for (const [first, last] of FOLDED_RANGES) {
        const folded = await readFoldedCharacters(admin.db, first, last);
        assert.equal(folded.length, last - first + 1);
        assert.deepEqual(
          folded.filter(
            (row) => row.text !== foldText(String.fromCodePoint(row.code))
          ),
          [],
          "PostgreSQL folds every character of the range as the device does"
        );
      }
      notes += 1;

      // ------------------------------------------------ the catalog
      const variantLabel = (entry: {
        productName: string;
        values: readonly { optionValueName: string }[];
      }) =>
        [
          entry.productName,
          ...entry.values.map((value) => value.optionValueName),
        ].join(" / ");
      const plain = (
        owner: TenantFixture,
        name: string,
        sku: string | null = null
      ) =>
        withTenantAs(database.db, owner, "product:create", (tx, identity) =>
          createProduct(tx, identity, { name, requestId: randomUUID(), sku })
        );
      const withColors = async (name: string, colors: string[]) => {
        const product = await plain(store, name);
        await withTenantAs(
          database.db,
          store,
          "product:update",
          (tx, identity) =>
            configureProductVariants(tx, identity, {
              expectedVersion: product.version,
              id: product.id,
              options: [{ name: "color", values: colors }],
              requestId: randomUUID(),
              variants: colors.map((color) => ({ values: { color } })),
            })
        );
      };
      await plain(store, "Relógio Ímã", "CAFÉ-01");
      await plain(store, "Relogio");
      await withColors("Camiseta", ["Azul", "Vermelho", "Café"]);
      await plain(store, "Desconto 100%", "a_b");
      await plain(store, "Desconto 1000", "axb");
      await plain(store, "Barra\\Invertida");
      await plain(store, "Calça  jeans");
      const archived = await plain(store, "Relógio arquivado");
      await withTenantAs(database.db, store, "product:update", (tx, identity) =>
        archiveProduct(tx, identity, {
          expectedVersion: archived.version,
          id: archived.id,
        })
      );
      await plain(otherStore, "Relógio da outra loja", "CAFÉ-01");

      const list = (
        options: ListInventoryBalancesOptions,
        owner: TenantFixture = store
      ) =>
        withTenantAs(database.db, owner, "inventory:read", (tx, identity) =>
          listInventoryBalances(tx, identity, { limit: 100, ...options })
        );
      const found = async (
        query: string,
        options: ListInventoryBalancesOptions = {}
      ) => (await list({ ...options, query })).entries.map(variantLabel);

      // ------------------------------------------------ accents and case, both sides
      for (const query of ["relogio", "RELÓGIO", "relógio", "Relo\u0301gio"]) {
        assert.deepEqual(await found(query), ["Relogio", "Relógio Ímã"], query);
      }
      assert.deepEqual(await found("ima"), ["Relógio Ímã"]);
      notes += 1;

      assert.deepEqual(
        await found("cafe"),
        ["Camiseta / Café", "Relógio Ímã"],
        "an option value and a SKU"
      );
      assert.deepEqual(await found("cafe-01"), ["Relógio Ímã"]);
      notes += 1;

      // ------------------------------------------------ typed wildcards are literal
      assert.deepEqual(await found("100%"), ["Desconto 100%"]);
      assert.deepEqual(await found("a_b"), ["Desconto 100%"]);
      assert.deepEqual(await found("barra\\inv"), ["Barra\\Invertida"]);
      assert.deepEqual(await found("%"), ["Desconto 100%"]);
      notes += 1;

      // ------------------------------------------------ loose words
      for (const query of [
        "camiseta azul",
        "azul camiseta",
        "  AZÚL   camiseta ",
        "cami\u00a0zul",
      ]) {
        assert.deepEqual(await found(query), ["Camiseta / Azul"], query);
      }
      assert.deepEqual(await found("camiseta azul vermelho"), []);
      assert.deepEqual(
        await found("jeans calca"),
        ["Calça  jeans"],
        "two spaces in the name"
      );
      assert.deepEqual(
        await found("cafe-01 relogio"),
        ["Relógio Ímã"],
        "SKU and name"
      );
      assert.deepEqual(
        await found("imacafe"),
        [],
        "a word does not span the name and the SKU"
      );
      notes += 1;

      const everything = (await list({})).entries.map(variantLabel);
      assert.equal(everything.length, 9);
      for (const query of ["", "   ", " \u00a0 "]) {
        assert.deepEqual(await found(query), everything, "an empty search");
      }
      notes += 1;

      // ------------------------------------------------ store, filters, order and pages
      assert.deepEqual(
        (await list({ query: "relogio" }, otherStore)).entries.map(
          variantLabel
        ),
        ["Relógio da outra loja"]
      );
      assert.deepEqual(await found("camiseta azul outra"), []);
      assert.deepEqual(await found("relogio", { includeArchived: true }), [
        "Relogio",
        "Relógio arquivado",
        "Relógio Ímã",
      ]);
      assert.deepEqual(await found("relogio", { stock: "with_stock" }), []);
      assert.deepEqual(await found("relogio", { stock: "without_stock" }), [
        "Relogio",
        "Relógio Ímã",
      ]);
      const whole = (await list({ query: "e" })).entries;
      const paged: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const page: Awaited<ReturnType<typeof list>> = await list({
          cursor,
          limit: 2,
          query: "e",
        });
        paged.push(...page.entries.map((entry) => entry.variantId));
        cursor = page.nextCursor;
        pages += 1;
        assert.ok(pages <= whole.length, "the walk ends");
      } while (cursor);
      assert.ok(pages > 2);
      assert.deepEqual(
        paged,
        whole.map((entry) => entry.variantId)
      );
      notes += 1;

      // ------------------------------------------------ the same variants without connection
      const copyOf = (collection: BootstrapCollection) =>
        withTenantAs(database.db, store, "sync:read", (tx, identity) =>
          readBootstrapPage(tx, identity, { collection })
        );
      const products = await copyOf("products");
      const variants = await copyOf("variants");
      const inventory = await copyOf("inventory");
      assert.ok(
        products.collection === "products" &&
          variants.collection === "variants" &&
          inventory.collection === "inventory"
      );
      const localEntries = localStockEntries({
        commands: [],
        inventory: inventory.rows,
        products: products.rows,
        variants: variants.rows,
      });
      assert.equal(localEntries.length, 10);
      const sameEverywhere = [
        "relogio",
        "RELÓGIO ímã",
        "cafe",
        "azul camiseta",
        "camiseta azul vermelho",
        "  calça   JEANS ",
        "100%",
        "a_b",
        "\\",
        "%",
        "^",
        "´",
        "· relogio",
        "cafe-01 ima",
        "nada parecido",
        "a e i o",
      ];
      for (const query of sameEverywhere) {
        const local = filterLocalStockEntries(localEntries, {
          productStatus: "active",
          query,
        }).entries.map((entry) => entry.variantId);
        const online = (await list({ query })).entries.map(
          (entry) => entry.variantId
        );
        assert.deepEqual(online.sort(), local.sort(), `"${query}"`);
      }
      notes += 1;

      // the contract's ceiling: 100 characters are at most 50 words, in one read
      const fiftyWords = Array.from("abcdefghijklmnopqrstuvwxyz0123456789")
        .concat(Array.from("çãéíóúâêôàüñö"), "!")
        .join(" ");
      assert.equal(fiftyWords.length, 99);
      assert.deepEqual(await found(fiftyWords), []);
      notes += 1;

      // ------------------------------------------------ the Histórico
      const stocked = async (name: string) => {
        const made = await createSellableProduct(rt, store, name, {
          cost: "5.00",
          quantity: 10,
        });
        return { quantity: 1, variantId: made.variantId };
      };
      const glasses = await stocked("Óculos de sol");
      const cap = await stocked("Boné 50%");
      const both = await confirmPlainSale(rt, store, [glasses, cap]);
      const onlyCap = await confirmPlainSale(rt, store, [cap]);
      const customer = await withTenantAs(
        database.db,
        store,
        "customer:update",
        (tx, identity) =>
          createCustomer(tx, identity, {
            name: "João da Silva",
            phone: "+55 11 98888-0002",
            requestId: randomUUID(),
          })
      );
      await withTenantAs(
        database.db,
        store,
        "sale:assign_customer",
        (tx, identity) =>
          changeSaleCustomerLink(tx, identity, {
            action: "assign",
            customerId: customer.id,
            expectedVersion: 0,
            saleId: both.sale.id,
          })
      );
      const history = async (
        options: SaleListOptions,
        owner: TenantFixture = store
      ) =>
        (
          await withTenantAs(database.db, owner, "sale:read", (tx, identity) =>
            listSales(tx, identity, options)
          )
        ).sales
          .map((sale) => sale.id)
          .sort();
      const bothSales = [both.sale.id, onlyCap.sale.id].sort();

      for (const customerQuery of ["joao", "JOÃO", "joao da silva"]) {
        assert.deepEqual(await history({ customerQuery }), [both.sale.id]);
      }
      for (const customerQuery of ["silva joao", "  SILVA   João "]) {
        assert.deepEqual(
          await history({ customerQuery }),
          [both.sale.id],
          "every word of the customer's name, in any order"
        );
      }
      assert.deepEqual(await history({ customerQuery: "joao souza" }), []);
      assert.deepEqual(await history({ customerQuery: "%" }), []);
      notes += 1;

      for (const query of ["oculos", "ÓCULOS", "sol oculos", " sol  óculos "]) {
        assert.deepEqual(await history({ query }), [both.sale.id], query);
      }
      assert.deepEqual(await history({ query: "bone" }), bothSales);
      assert.deepEqual(await history({ query: "50%" }), bothSales);
      assert.deepEqual(await history({ query: "5_%" }), []);
      const pageOf = (offset: number) =>
        withTenantAs(database.db, store, "sale:read", (tx, identity) =>
          listSales(tx, identity, { limit: 1, offset, query: "bone" })
        );
      const newest = await pageOf(0);
      const oldest = await pageOf(1);
      assert.deepEqual(
        [newest, oldest].map((page) => page.sales.map((sale) => sale.id)),
        [[onlyCap.sale.id], [both.sale.id]],
        "newest first, one sale a page"
      );
      assert.deepEqual([newest.hasMore, oldest.hasMore], [true, false]);
      assert.deepEqual(await history({ query: "   " }), bothSales);
      notes += 1;

      assert.deepEqual(
        await history({ query: "oculos bone" }),
        [],
        "two words in two items of one sale do not count"
      );
      assert.deepEqual(await history({ query: "oculos" }, otherStore), []);
      assert.deepEqual(
        await history({ customerQuery: "joao", status: "cancelled" }),
        []
      );
      notes += 1;

      // ------------------------------------------------ the sales of one customer, by ID
      const customerOf = (owner: TenantFixture, name: string, phone: string) =>
        withTenantAs(database.db, owner, "customer:update", (tx, identity) =>
          createCustomer(tx, identity, { name, phone, requestId: randomUUID() })
        );
      const namesake = await customerOf(
        store,
        "João da Silva",
        "+55 11 98888-0003"
      );
      const longer = await customerOf(
        store,
        "João da Silva Neto",
        "+55 11 98888-0004"
      );
      const link = (
        action: "assign" | "reassign",
        saleId: string,
        customerId: string,
        expectedVersion: number
      ) =>
        withTenantAs(
          database.db,
          store,
          "sale:assign_customer",
          (tx, identity) =>
            changeSaleCustomerLink(tx, identity, {
              action,
              customerId,
              expectedVersion,
              saleId,
            })
        );
      await link("assign", onlyCap.sale.id, namesake.id, 0);
      assert.deepEqual(
        await history({ customerQuery: "joao da silva" }),
        bothSales,
        "by name, the namesakes come together"
      );
      assert.deepEqual(await history({ customerId: customer.id }), [
        both.sale.id,
      ]);
      assert.deepEqual(await history({ customerId: namesake.id }), [
        onlyCap.sale.id,
      ]);
      assert.deepEqual(await history({ customerId: longer.id }), []);
      notes += 1;

      await link("reassign", onlyCap.sale.id, longer.id, 1);
      assert.deepEqual(
        await history({ customerId: namesake.id }),
        [],
        "a sale moved to another customer leaves the first one"
      );
      assert.deepEqual(await history({ customerId: longer.id }), [
        onlyCap.sale.id,
      ]);
      notes += 1;

      const stranger = await customerOf(
        otherStore,
        "João da Silva",
        "+55 11 98888-0005"
      );
      assert.deepEqual(
        await history({ customerId: stranger.id }),
        [],
        "the customer of another store finds no sale here"
      );
      assert.deepEqual(
        await history({ customerId: customer.id }, otherStore),
        [],
        "another store does not reach the sales of this one"
      );
      assert.deepEqual(
        await history({ customerId: customer.id, status: "cancelled" }),
        []
      );
      notes += 1;

      // ------------------------------------------------ the words of a customer's name, one sale for each customer
      const saleTo = async (
        owner: TenantFixture,
        name: string,
        phone: string
      ) => {
        const made = await createSellableProduct(rt, owner, `Item ${phone}`, {
          cost: "5.00",
          quantity: 1,
        });
        const { sale } = await confirmPlainSale(rt, owner, [
          { quantity: 1, variantId: made.variantId },
        ]);
        const buyer = await customerOf(owner, name, phone);
        await withTenantAs(
          database.db,
          owner,
          "sale:assign_customer",
          (tx, identity) =>
            changeSaleCustomerLink(tx, identity, {
              action: "assign",
              customerId: buyer.id,
              expectedVersion: 0,
              saleId: sale.id,
            })
        );
        return sale.id;
      };
      const here = await saleTo(
        store,
        "Maria de Souza Silva",
        "+55 11 98888-0006"
      );
      await saleTo(store, "Maria Souza", "+55 11 98888-0007");
      const elsewhere = await saleTo(
        otherStore,
        "Maria de Souza Silva",
        "+55 11 98888-0008"
      );
      for (const customerQuery of ["maria silva", "silva maria"]) {
        assert.deepEqual(
          await history({ customerQuery }),
          [here],
          customerQuery
        );
        assert.deepEqual(
          await history({ customerQuery }, otherStore),
          [elsewhere],
          customerQuery
        );
      }
      notes += 1;

      assert.equal(notes, 16, "every check of the gate ran");
      console.log(
        `gate-note: ${notes} cases passed (folding equal to the device's; accents, words and literal wildcards in stock and sales; store, filters and pages; the sales of one customer by ID; ${sameEverywhere.length} searches equal with and without connection)`
      );
      console.log(
        JSON.stringify(
          { branch, database: serverRow.database_name, status: "passed" },
          null,
          2
        )
      );
    } finally {
      await database.pool.end();
    }
  } finally {
    if (loginRole) {
      await admin.pool.query(`DROP ROLE IF EXISTS "${loginRole}"`);
    }
    await admin.pool.end();
  }
}

run().catch((error: unknown) => {
  console.error(
    `Text search PostgreSQL gate failed (${redactedFailure(error)})`
  );
  if (error instanceof assert.AssertionError) {
    console.error(error.message);
  }
  process.exitCode = 1;
});
