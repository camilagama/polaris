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

const CUSTOMER = "0199c2d0-0000-7000-8000-000000000071";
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

describe("the sales of one customer", () => {
  it("compares the ID with the latest link of the sale, inside the organization", async () => {
    const { params, sql } = await conditionOf({ customerId: CUSTOMER });
    expect(params).toEqual(["org-own", CUSTOMER]);
    expect(sql).toContain('"sale_customer_links"."customer_id" = $2');
    expect(sql).toContain(
      '"sale_customer_links"."organization_id" = "sales"."organization_id"'
    );
    expect(sql).toContain("max(latest.version)");
  });

  it("adds nothing when no customer is asked for", async () => {
    const { params, sql } = await conditionOf({});
    expect(params).toEqual(["org-own"]);
    expect(sql).not.toContain("sale_customer_links");
  });
});
