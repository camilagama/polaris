import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import {
  listSales,
  SALE_READ_CAPABILITY,
  type SaleListOptions,
} from "./sale-query-repository";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "./tenant-transaction";

const identity = {
  capability: SALE_READ_CAPABILITY,
  organizationId: "org-own",
} as unknown as TenantRequestIdentity;

/** The condition of the first statement of the list, which finds no sale. */
async function conditionOf(options: SaleListOptions) {
  const conditions: SQL[] = [];
  const query = {
    from: () => query,
    limit: () => query,
    offset: () => Promise.resolve([]),
    orderBy: () => query,
    where: (built: SQL) => {
      conditions.push(built);
      return query;
    },
  };
  await listSales(
    { select: () => query } as unknown as TenantRequestTransaction,
    identity,
    options
  );
  const [condition] = conditions;
  if (!condition) {
    throw new Error("the list read no sale header");
  }
  return new PgDialect().sqlToQuery(condition);
}

describe("o filtro Cliente do Histórico no servidor", () => {
  it.each([
    ["maria silva", ["%maria%", "%silva%"]],
    ["silva maria", ["%silva%", "%maria%"]],
    ["  SILVA \t\u00a0 María ", ["%SILVA%", "%María%"]],
  ])(
    "AC-3: %j pede cada palavra, em qualquer ordem, no nome do cliente atual",
    async (customerQuery, patterns) => {
      const { params, sql } = await conditionOf({ customerQuery });
      expect(params).toEqual(["org-own", ...patterns]);
      expect(sql).toContain("LIKE ALL (ARRAY[");
      expect(sql.match(/"customers"\."name"/g)).toHaveLength(1);
      expect(sql).toContain("max(latest.version)");
    }
  );

  it("AC-5: o vínculo e o cliente ficam presos à loja da venda", async () => {
    const { sql } = await conditionOf({ customerQuery: "maria silva" });
    expect(sql).toContain('"sales"."organization_id" = $1');
    expect(sql).toContain(
      '"sale_customer_links"."organization_id" = "sales"."organization_id"'
    );
    expect(sql).toContain(
      '"customers"."organization_id" = "sale_customer_links"."organization_id"'
    );
  });

  it("texto só de espaços não filtra", async () => {
    const { params, sql } = await conditionOf({ customerQuery: " \t\u00a0 " });
    expect(params).toEqual(["org-own"]);
    expect(sql).not.toContain("sale_customer_links");
  });

  it("%, _ e \\ são texto", async () => {
    const { params } = await conditionOf({ customerQuery: "% _ \\" });
    expect(params).toEqual(["org-own", "%\\%%", "%\\_%", "%\\\\%"]);
  });
});
