import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import type { createDatabase } from "./client";
import {
  type TenantRequestTransaction,
  withAuthorizedTenantTransaction,
} from "./tenant-transaction";

type Database = ReturnType<typeof createDatabase>["db"];

describe("the limits of a tenant transaction", () => {
  // the values themselves matter: they bound how long one stuck sale holds a product lock for everyone else
  it("cuts a statement at 30 s, a lock wait at 20 s and an idle transaction at 60 s", async () => {
    const statements: SQL[] = [];
    const transaction = {
      execute: (statement: SQL) => {
        statements.push(statement);
        return Promise.resolve({ rows: [{ member_role: "owner" }] });
      },
    } as unknown as TenantRequestTransaction;
    const database = {
      transaction: (work: (tx: TenantRequestTransaction) => Promise<void>) =>
        work(transaction),
    } as unknown as Database;

    await withAuthorizedTenantTransaction(
      database,
      {
        authenticatedUserId: "authenticated-user",
        capability: "catalog:read",
        requestedOrganizationId: "requested-organization",
        requireLegalAcceptance: false,
      },
      () => Promise.resolve()
    );

    const [entry] = statements.map((statement) =>
      new PgDialect().sqlToQuery(statement)
    );
    expect(entry?.params.slice(-3)).toEqual([30_000, 20_000, 60_000]);
  });
});
