import { getTableName, type SQL, sql, type Table } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { listSales, SALE_READ_CAPABILITY } from "./sale-query-repository";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "./tenant-transaction";

const identity = {
  capability: SALE_READ_CAPABILITY,
  organizationId: "org-own",
} as unknown as TenantRequestIdentity;

type Row = Record<string, unknown>;

const BY_POSITION = '"sale_items"."position" asc';
const dialect = new PgDialect();
const render = (expression: SQL) => dialect.sqlToQuery(sql`${expression}`).sql;

/**
 * The statements the list builds, answered from the rows given per table: each answer carries only the columns the
 * statement selected, and keeps the stored order unless the statement asks for the items by position.
 */
function database(tables: Record<string, Row[]>) {
  const reads: string[] = [];
  const select = (fields?: Record<string, unknown>) => ({
    from(table: Table) {
      const name = getTableName(table);
      reads.push(name);
      let rows = [...(tables[name] ?? [])];
      const query = {
        limit: () => query,
        offset: () => query,
        orderBy(...expressions: SQL[]) {
          if (expressions.map(render).includes(BY_POSITION)) {
            rows.sort((a, b) => Number(a.position) - Number(b.position));
          }
          return query;
        },
        // biome-ignore lint/suspicious/noThenProperty: a drizzle query is awaited
        then(resolve: (value: Row[]) => unknown) {
          rows = fields
            ? rows.map((row) =>
                Object.fromEntries(
                  Object.keys(fields).map((key) => [key, row[key]])
                )
              )
            : rows;
          return Promise.resolve(rows).then(resolve);
        },
        where: () => query,
      };
      return query;
    },
  });
  return {
    reads,
    transaction: { select } as unknown as TenantRequestTransaction,
  };
}

const header = (id: string, itemCount: number) => ({
  confirmedAt: new Date("2026-10-14T12:00:01.000Z"),
  id,
  itemCount,
  occurredAt: new Date("2026-10-14T12:00:00.000Z"),
  occurredOn: "2026-10-14",
});

const item = (saleId: string, position: number, productLabel: string) => ({
  chargedUnitPrice: "10.00",
  position,
  productLabel,
  quantity: 1,
  saleId,
});

describe("the item the sale list names", () => {
  it("is the label stored in the sale at the lowest position, not the current name of the product", async () => {
    const { reads, transaction } = database({
      // the catalogue has since renamed the product: the list must not read it
      products: [{ name: "Nome novo do catálogo" }],
      sale_items: [
        item("sale-a", 1, "Caneca"),
        item("sale-b", 0, "Calça jeans"),
        item("sale-a", 0, "Relógio Ímã — Azul"),
      ],
      sales: [header("sale-a", 2), header("sale-b", 1)],
    });

    const result = await listSales(transaction, identity);

    expect(result.sales.map((sale) => sale.firstItemLabel)).toEqual([
      "Relógio Ímã — Azul",
      "Calça jeans",
    ]);
    expect(reads).not.toContain("products");
    expect(reads).not.toContain("product_variants");
  });

  it("comes from the one read of the items, with the same statements for one sale or for many", async () => {
    const storeOf = (count: number) =>
      database({
        sale_items: Array.from({ length: count }, (_, n) =>
          item(`sale-${n}`, 0, `Produto ${n}`)
        ),
        sales: Array.from({ length: count }, (_, n) => header(`sale-${n}`, 1)),
      });
    const one = storeOf(1);
    const many = storeOf(30);

    await listSales(one.transaction, identity);
    const result = await listSales(many.transaction, identity);

    expect(result.sales.at(-1)?.firstItemLabel).toBe("Produto 29");
    expect(many.reads).toEqual(one.reads);
    expect(many.reads.filter((name) => name === "sale_items")).toHaveLength(1);
  });
});
