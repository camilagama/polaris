import { drizzle } from "drizzle-orm/pg-proxy";
import { describe, expect, it } from "vitest";
import {
  EconomicsSnapshotRequiredError,
  readPeriodFacts,
} from "./economics-repository";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "./tenant-transaction";
import { TenantAuthorizationError } from "./tenant-transaction";

type Row = Record<string, string | number | null>;

const SELECT_CLAUSE = /^select (.+?) from "(\w+)"/;
const COLUMN = /^"(\w+)"$/;

const identity = {
  capability: "goal:manage",
  organizationId: "org",
} as TenantRequestIdentity;

const PERIOD = { from: "2026-10-01", to: "2026-10-31" };

const item = (saleId: string, position: number): Row => ({
  charged_unit_price: "10.00",
  position,
  product_id: `product-${position}`,
  quantity: 1,
  sale_id: saleId,
  unit_cost: "4.000000",
});

const expense = (
  amount: string,
  competenceOn: string,
  saleId: string | null,
  voidedAt: string | null = null
): Row => ({
  amount,
  competence_on: competenceOn,
  sale_id: saleId,
  voided_at: voidedAt,
});

/** Every read brings a different number of rows, so a count under the wrong name shows. */
const repeated = (count: number, row: Row): Row[] =>
  Array.from({ length: count }, () => ({ ...row }));

const CANCELLATIONS: Row[] = [{ sale_id: "sale-cancelled" }];

const TABLES: Record<string, Row[]> = {
  expenses: [
    expense("1.00", "2026-10-01", null),
    expense("2.00", "2026-10-31", null),
    expense("4.00", "2026-10-15", null, "2026-10-16T12:00:00Z"),
    expense("8.00", "2026-11-01", null),
    expense("16.00", "2026-10-10", "sale-kept"),
    expense("32.00", "2026-10-10", "sale-kept", "2026-10-11T12:00:00Z"),
    expense("64.00", "2026-10-20", "sale-cancelled"),
    expense("128.00", "2026-10-10", "sale-kept"),
    expense("256.00", "2026-10-10", "sale-kept"),
  ],
  sale_adjustments: repeated(6, {
    amount: "1.00",
    kind: "discount",
    sale_id: "sale-kept",
  }),
  sale_cancellations: CANCELLATIONS,
  sale_items: [
    item("sale-kept", 0),
    item("sale-kept", 1),
    item("sale-kept", 2),
    item("sale-kept", 3),
    item("sale-cancelled", 0),
  ],
  sale_payments: repeated(7, {
    anticipation_fee_amount_snapshot: "0.00",
    processing_fee_amount_snapshot: "0.00",
    sale_id: "sale-kept",
  }),
  sale_return_items: repeated(8, {
    item_position: 0,
    restocked_quantity: 0,
    returned_quantity: 1,
    sale_id: "sale-kept",
  }),
  sales: [
    { id: "sale-kept", occurred_on: "2026-10-10" },
    { id: "sale-cancelled", occurred_on: "2026-10-31" },
  ],
};

/** An expense counts on its own only without a sale or with a cancelled one. */
const WITHOUT_LIVE_SALE = '"expenses"."sale_id" IS NULL OR EXISTS';

/** The conditions of the statement over this table's rows: null tests and date bounds. */
function matches(
  row: Row,
  table: string,
  statement: string,
  params: unknown[]
): boolean {
  const where = statement.slice(statement.indexOf(" where ") + 1);
  if (
    where.includes(WITHOUT_LIVE_SALE) &&
    row.sale_id !== null &&
    !CANCELLATIONS.some((cancelled) => cancelled.sale_id === row.sale_id)
  ) {
    return false;
  }
  return Object.entries(row).every(([column, value]) => {
    const name = `"${table}"."${column}"`;
    if (where.includes(`${name} is not null`) && value === null) {
      return false;
    }
    if (where.includes(`${name} is null`) && value !== null) {
      return false;
    }
    const bounds = [
      ...where.matchAll(
        new RegExp(String.raw`"${table}"\."${column}" (>=|<=|<|>) \$(\d+)`, "g")
      ),
    ];
    return bounds.every(([, operator, index]) => {
      const bound = String(params[Number(index) - 1]);
      const text = String(value);
      return {
        "<": text < bound,
        "<=": text <= bound,
        ">": text > bound,
        ">=": text >= bound,
      }[operator as "<" | "<=" | ">" | ">="];
    });
  });
}

/** A transaction that builds the repository's real statements and answers each with the stored rows it asks for. */
function store(isolation: string) {
  const statements: string[] = [];
  const database = drizzle((statement, params) => {
    statements.push(statement);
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
    const rows = (TABLES[table] ?? [])
      .filter((row) => matches(row, table, statement, params))
      .map((row) => names.map((name) => row[name]));
    return Promise.resolve({ rows });
  });
  const transaction = {
    execute: () => Promise.resolve({ rows: [{ level: isolation }] }),
    select: database.select.bind(database),
  } as unknown as TenantRequestTransaction;
  return { statements, transaction };
}

describe("readPeriodFacts: the facts a goal is measured with", () => {
  it("brings the sales of the period with the cancelled one marked and only the active expenses of each sale", async () => {
    const { transaction } = store("repeatable read");

    const facts = await readPeriodFacts(transaction, identity, PERIOD);

    expect(
      facts.sales.map(({ cancelled, linkedExpenses, occurredOn }) => ({
        cancelled,
        linkedExpenses,
        occurredOn,
      }))
    ).toEqual([
      {
        cancelled: false,
        linkedExpenses: ["16.00", "128.00", "256.00"],
        occurredOn: "2026-10-10",
      },
      {
        cancelled: true,
        linkedExpenses: ["64.00"],
        occurredOn: "2026-10-31",
      },
    ]);
  });

  it("takes the active expenses without a sale from the first to the last date of the period", async () => {
    const { transaction } = store("repeatable read");

    const facts = await readPeriodFacts(transaction, identity, PERIOD);

    expect(facts.operatingExpenses).toEqual(["1.00", "2.00", "64.00"]);
  });

  it("records how many rows each read brought, each under its own name", async () => {
    const { transaction } = store("repeatable read");

    const facts = await readPeriodFacts(transaction, identity, PERIOD);

    expect(facts.reads).toEqual({
      adjustments: 6,
      cancellations: 1,
      items: 5,
      linkedExpenses: 4,
      operatingExpenses: 3,
      payments: 7,
      returnLines: 8,
      sales: 2,
    });
  });

  it("refuses a transaction below repeatable read, before any table is read", async () => {
    const { statements, transaction } = store("read committed");

    await expect(
      readPeriodFacts(transaction, identity, PERIOD)
    ).rejects.toBeInstanceOf(EconomicsSnapshotRequiredError);
    expect(statements).toEqual([]);
  });

  it("refuses a capability without the report, before any table is read", async () => {
    const { statements, transaction } = store("repeatable read");

    await expect(
      readPeriodFacts(
        transaction,
        { ...identity, capability: "sale:create" },
        PERIOD
      )
    ).rejects.toBeInstanceOf(TenantAuthorizationError);
    expect(statements).toEqual([]);
  });
});
