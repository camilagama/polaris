import type { SaleAdjustmentKind } from "@polaris/domain/economics/sale-economics";
import { InvalidSaleFactError } from "@polaris/domain/economics/sale-economics";
import { drizzle } from "drizzle-orm/pg-proxy";
import { describe, expect, it } from "vitest";
import { readPeriodFacts } from "./economics-repository";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "./tenant-transaction";

type Row = Record<string, string | number | null>;

const SELECT_CLAUSE = /^select (.+?) from "(\w+)"/;
const COLUMN = /^"(\w+)"$/;

const identity = {
  capability: "goal:manage",
  organizationId: "org",
} as TenantRequestIdentity;

const PERIOD = { from: "2026-10-01", to: "2026-10-31" };

/** Typed by the domain's union: a kind added there has to be listed here. */
const KNOWN_AMOUNTS: Record<SaleAdjustmentKind, string> = {
  discount: "1.00",
  freight: "2.00",
  payment_surcharge: "3.00",
  surcharge: "4.00",
};

const KNOWN = Object.entries(KNOWN_AMOUNTS).map(([kind, amount]) => ({
  amount,
  kind,
}));

/** A transaction that builds the repository's real statements over one sale with these adjustments. */
function storeWith(adjustments: { amount: string; kind: string }[]) {
  const tables: Record<string, Row[]> = {
    sale_adjustments: adjustments.map((row) => ({
      ...row,
      sale_id: "sale",
    })),
    sales: [{ id: "sale", occurred_on: "2026-10-10" }],
  };
  const database = drizzle((statement) => {
    const [, columns, table] = SELECT_CLAUSE.exec(statement) as unknown as [
      string,
      string,
      string,
    ];
    const names = columns.split(", ").map((column) => {
      const match = COLUMN.exec(column);
      if (!match) {
        throw new Error(`unexpected column ${column}`);
      }
      return match[1] as string;
    });
    const rows = (tables[table] ?? []).map((row) =>
      names.map((name) => row[name])
    );
    return Promise.resolve({ rows });
  });
  return {
    execute: () => Promise.resolve({ rows: [{ level: "repeatable read" }] }),
    select: database.select.bind(database),
  } as unknown as TenantRequestTransaction;
}

describe("readPeriodFacts: the kind of each adjustment", () => {
  it("passes every kind the calculation knows", async () => {
    const facts = await readPeriodFacts(storeWith(KNOWN), identity, PERIOD);

    expect(facts.sales.map((sale) => sale.adjustments)).toEqual([KNOWN]);
  });

  it("refuses a kind the calculation has no place for, even among known ones", async () => {
    const transaction = storeWith([...KNOWN, { amount: "5.00", kind: "tip" }]);

    await expect(
      readPeriodFacts(transaction, identity, PERIOD)
    ).rejects.toBeInstanceOf(InvalidSaleFactError);
  });
});
