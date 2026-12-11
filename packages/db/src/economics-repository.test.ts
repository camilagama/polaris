import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { InvalidSaleFactError } from "@polaris/domain/economics/sale-economics";
import {
  dailySalesQuery,
  foldPayments,
  inBlocks,
  InvalidEconomicsPeriodError,
  MAX_DAILY_SALES_DAYS,
  MAX_ECONOMICS_PERIOD_DAYS,
  periodSummaryQuery,
  readDailySales,
  readPeriodSummary,
} from "./economics-repository";
import { TenantAuthorizationError } from "./tenant-transaction";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "./tenant-transaction";

const PRODUCT_ORGANIZATION = /\bproduct\.organization_id = \$\d+/;
const TABLE_ALIAS = /\bpublic\.(\w+) AS (\w+)/g;

describe("inBlocks", () => {
  it("splits a list into consecutive blocks that keep every value once and in order", () => {
    expect(inBlocks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(inBlocks([], 3)).toEqual([]);
    expect(inBlocks([1, 2, 3], 3)).toEqual([[1, 2, 3]]);
  });

  it("keeps a very long list under the block size", () => {
    const ids = Array.from({ length: 70_000 }, (_, index) => index);
    const blocks = inBlocks(ids, 5000);
    expect(blocks).toHaveLength(14);
    expect(
      Math.max(...blocks.map((block) => block.length))
    ).toBeLessThanOrEqual(5000);
    expect(blocks.flat()).toEqual(ids);
  });
});

/** Each `public.<table> AS <alias>` of a statement whose alias is never tied to an organization in it. */
function tablesWithoutOrganization(text: string): string[] {
  const tied = (table: string, alias: string) =>
    new RegExp(
      table === "organizations"
        ? String.raw`\b${alias}\.id = \$\d+`
        : String.raw`\b${alias}\.organization_id = (?:\$\d+|(?:sale|expense)\.organization_id)`
    ).test(text);
  return [...text.matchAll(TABLE_ALIAS)]
    .filter(([, table, alias]) => !tied(table as string, alias as string))
    .map(([, table, alias]) => `${table} AS ${alias}`);
}

describe("the statements of a period filter every table by the organization, besides RLS", () => {
  const dialect = new PgDialect();
  const period = { from: "2026-10-01", to: "2026-10-31" };
  const statements = {
    dailySalesQuery: dailySalesQuery("org", period),
    periodSummaryQuery: periodSummaryQuery("org", period),
    "periodSummaryQuery with a ranking": periodSummaryQuery("org", period, 3),
    "periodSummaryQuery by month": periodSummaryQuery("org", period, 3, {
      asOf: "2026-10-15T12:00:00.000Z",
    }),
  };

  it.each(Object.entries(statements))("%s", (_name, statement) => {
    const { sql } = dialect.sqlToQuery(statement);
    expect([...sql.matchAll(TABLE_ALIAS)].length).toBeGreaterThan(4);
    expect(tablesWithoutOrganization(sql)).toEqual([]);
  });

  it("finds a table read without the organization (control)", () => {
    const { sql } = dialect.sqlToQuery(periodSummaryQuery("org", period, 3));
    const planted = sql.replace(PRODUCT_ORGANIZATION, "product.id IS NOT NULL");
    expect(planted).not.toBe(sql);
    expect(tablesWithoutOrganization(planted)).toEqual(["products AS product"]);
  });
});

const identity = {
  capability: "report:read",
  organizationId: "org",
} as unknown as TenantRequestIdentity;

/** A transaction that answers every statement with these rows, and keeps the statements it was given. */
function answering(rows: readonly Record<string, unknown>[]) {
  const statements: string[] = [];
  const parameters: unknown[][] = [];
  const dialect = new PgDialect();
  const transaction = {
    execute: (statement: Parameters<PgDialect["sqlToQuery"]>[0]) => {
      const query = dialect.sqlToQuery(statement);
      statements.push(query.sql);
      parameters.push(query.params);
      return Promise.resolve({ rows });
    },
  } as unknown as TenantRequestTransaction;
  return { parameters, statements, transaction };
}

const ZERO_ROW = {
  anticipation: "0",
  cogs: "0",
  discounts: "0",
  gross: "0",
  invalid: 0,
  lines: 0,
  linked: "0",
  linked_count: 0,
  operating: "0",
  operating_count: 0,
  processing: "0",
  returns: "0",
  sales: 0,
  surcharges: "0",
  units: "0",
  unknown_anticipation: 0,
  unknown_cost: 0,
  unknown_processing: 0,
  unknown_sales: 0,
};

function dayRows(from: string, count: number) {
  return Array.from({ length: count }, (_, index) => ({
    ...ZERO_ROW,
    date: new Date(Date.parse(`${from}T00:00:00Z`) + index * 86_400_000)
      .toISOString()
      .slice(0, 10),
    gross: String(100 * (index + 1)),
    sales: 1,
  }));
}

interface MonthRowShape {
  after_today?: boolean;
  date: string;
  days: number;
  last_date: string;
  operating?: string;
  unknown_sales?: number;
}

function monthRows(today: string, rows: readonly MonthRowShape[]) {
  return rows.map((row) => ({
    ...ZERO_ROW,
    after_today: false,
    gross: "1000",
    operating: "0",
    sales: 2,
    today,
    unknown_days: row.unknown_sales ? 1 : 0,
    ...row,
  }));
}

describe("readPeriodSummary: one entry per date up to 62 days, per month above", () => {
  it("reads 62 days by date, with the same statement and the same answer as before (no granularity, nothing apart)", async () => {
    const period = { from: "2026-09-01", to: "2026-11-01" };
    const { statements, transaction } = answering(dayRows(period.from, 62));
    const read = await readPeriodSummary(transaction, identity, period);
    expect(Object.keys(read)).toEqual(["daily", "reads", "result"]);
    expect(read.daily).toHaveLength(62);
    expect(Object.keys(read.daily[0] ?? {})).toEqual([
      "date",
      "netSales",
      "salesCount",
      "costs",
      "operatingExpenses",
      "operatingResult",
    ]);
    expect(statements).toEqual([
      new PgDialect().sqlToQuery(periodSummaryQuery("org", period)).sql,
    ]);
    expect(statements[0]).not.toContain("store_today");
  });

  it("reads 63 days by month: the ends cut by the period, each month with its last date, its days and its unknown days", async () => {
    const period = { from: "2026-08-15", to: "2026-10-16" };
    const { statements, transaction } = answering(
      monthRows("2026-11-04", [
        { date: "2026-08-15", days: 17, last_date: "2026-08-31" },
        {
          date: "2026-09-01",
          days: 30,
          last_date: "2026-09-30",
          unknown_sales: 1,
        },
        { date: "2026-10-01", days: 16, last_date: "2026-10-16" },
      ])
    );
    const read = await readPeriodSummary(transaction, identity, period, {
      asOf: "2026-11-04T15:00:00.000Z",
    });
    expect(statements[0]).toContain("store_today");
    expect(read.granularity).toBe("month");
    expect(read.afterToday).toBeUndefined();
    expect(read.daily).toEqual([
      expect.objectContaining({
        costs: "0.00",
        date: "2026-08-15",
        days: 17,
        netSales: "10.00",
        salesCount: 2,
        to: "2026-08-31",
        unknownDays: 0,
      }),
      expect.objectContaining({
        costs: null,
        date: "2026-09-01",
        days: 30,
        operatingResult: null,
        to: "2026-09-30",
        unknownDays: 1,
      }),
      expect.objectContaining({ date: "2026-10-01", to: "2026-10-16" }),
    ]);
    expect(read.result.netSales).toBe("30.00");
    expect(read.reads.days).toBe(3);
  });

  it("ends the month of today at today and keeps the dates after it apart, in the result too (D2-a)", async () => {
    const period = { from: "2026-09-20", to: "2026-12-18" };
    const { transaction } = answering(
      monthRows("2026-11-04", [
        { date: "2026-09-20", days: 11, last_date: "2026-09-30" },
        { date: "2026-10-01", days: 31, last_date: "2026-10-31" },
        { date: "2026-11-01", days: 4, last_date: "2026-11-04" },
        {
          after_today: true,
          date: "2026-11-05",
          days: 44,
          last_date: "2026-12-18",
          operating: "30000",
        },
      ]).map((row) =>
        row.after_today
          ? { ...row, gross: "0", operating_count: 1, sales: 0 }
          : row
      )
    );
    const read = await readPeriodSummary(transaction, identity, period, {
      asOf: "2026-11-04T15:00:00.000Z",
    });
    expect(read.daily.map((month) => month.date)).toEqual([
      "2026-09-20",
      "2026-10-01",
      "2026-11-01",
    ]);
    expect(read.daily.at(-1)).toEqual(
      expect.objectContaining({ days: 4, to: "2026-11-04" })
    );
    expect(read.afterToday).toEqual(
      expect.objectContaining({
        costs: "300.00",
        date: "2026-11-05",
        days: 44,
        operatingExpenses: "300.00",
        to: "2026-12-18",
      })
    );
    expect(read.result.operatingExpenses).toBe("300.00");
    expect(read.result.netSales).toBe("30.00");
    expect(read.reads.days).toBe(4);
  });

  it.each([
    [
      "a month missing",
      [{ date: "2026-08-15", days: 17, last_date: "2026-08-31" }],
    ],
    [
      "a month not cut by the period",
      [
        { date: "2026-08-01", days: 31, last_date: "2026-08-31" },
        { date: "2026-09-01", days: 30, last_date: "2026-09-30" },
        { date: "2026-10-01", days: 16, last_date: "2026-10-16" },
      ],
    ],
    [
      "a wrong count of days",
      [
        { date: "2026-08-15", days: 17, last_date: "2026-08-31" },
        { date: "2026-09-01", days: 29, last_date: "2026-09-30" },
        { date: "2026-10-01", days: 16, last_date: "2026-10-16" },
      ],
    ],
    [
      "dates after today in a month",
      [
        { date: "2026-08-15", days: 17, last_date: "2026-08-31" },
        { date: "2026-09-01", days: 30, last_date: "2026-09-30" },
        { date: "2026-10-01", days: 16, last_date: "2026-10-16" },
      ],
      "2026-10-10",
    ],
  ])(
    "refuses a monthly answer with %s",
    async (_, rows, today = "2026-11-04") => {
      const { transaction } = answering(monthRows(today, rows));
      await expect(
        readPeriodSummary(
          transaction,
          identity,
          { from: "2026-08-15", to: "2026-10-16" },
          { asOf: "2026-11-04T15:00:00.000Z" }
        )
      ).rejects.toBeInstanceOf(InvalidSaleFactError);
    }
  );

  it("refuses a monthly answer with no row (the store's today was not read)", async () => {
    const { transaction } = answering([]);
    await expect(
      readPeriodSummary(transaction, identity, {
        from: "2026-01-01",
        to: "2026-11-04",
      })
    ).rejects.toBeInstanceOf(InvalidSaleFactError);
  });
});

describe("readPeriodSummary: a capa de cada produto do ranking", () => {
  const period = { from: "2026-10-01", to: "2026-10-31" };
  const FIRST = "0199c2d0-0000-7000-8000-0000000000b1";
  const SECOND = "0199c2d0-0000-7000-8000-0000000000b2";
  const COVER = "0199c2d0-0000-7000-8000-0000000000c1";

  function withCovers(covers: Record<string, string>) {
    const ranking = JSON.stringify(
      [FIRST, SECOND].map((productId, index) => ({
        deleted: false,
        name: `Produto ${index + 1}`,
        netCents: "1000",
        productId,
        quantity: 2,
      }))
    );
    const rows = dayRows(period.from, 31).map((row, index) => ({
      ...row,
      ...(index === 0 ? { top_products: ranking } : {}),
    }));
    const asked: unknown[] = [];
    const base = answering(rows).transaction as unknown as Record<
      string,
      unknown
    >;
    const query = {
      from: () => query,
      orderBy: () =>
        Promise.resolve(
          Object.entries(covers).map(([productId, coverAssetId]) => ({
            coverAssetId,
            productId,
          }))
        ),
      where: (condition: unknown) => {
        asked.push(condition);
        return query;
      },
    };
    const transaction = {
      ...base,
      selectDistinctOn: () => query,
    } as unknown as TenantRequestTransaction;
    return { asked, transaction };
  }

  it("com a opção covers, cada entrada diz a capa ou null, com uma consulta a mais", async () => {
    const { asked, transaction } = withCovers({ [FIRST]: COVER });
    const read = await readPeriodSummary(transaction, identity, period, {
      covers: true,
      topProducts: 5,
    });
    expect(asked).toHaveLength(1);
    expect(read.topProducts?.map((entry) => entry.coverAssetId)).toEqual([
      COVER,
      null,
    ]);
  });

  it("sem a opção, a resposta não tem o campo e nenhuma consulta de capa sai", async () => {
    const { asked, transaction } = withCovers({ [FIRST]: COVER });
    const read = await readPeriodSummary(transaction, identity, period, {
      topProducts: 5,
    });
    expect(asked).toHaveLength(0);
    expect(read.topProducts?.[0]).not.toHaveProperty("coverAssetId");
  });

  it("sem ranking pedido, covers não faz consulta nenhuma", async () => {
    const { asked, transaction } = withCovers({ [FIRST]: COVER });
    await readPeriodSummary(transaction, identity, period, { covers: true });
    expect(asked).toHaveLength(0);
  });
});

describe("foldPayments: the fees of a sale are the sum of its payments' fees", () => {
  const part = (
    saleId: string,
    processingFee: string | null,
    anticipationFee: string | null
  ) => ({ anticipationFee, processingFee, saleId });

  it("keeps the fees of a sale with one payment", () => {
    expect(foldPayments([part("a", "1.50", "0.00")]).get("a")).toEqual({
      anticipationFee: "0.00",
      processingFee: "1.50",
    });
  });

  it("adds the fees of two payments in cents", () => {
    const folded = foldPayments([
      part("a", "1.50", "0.00"),
      part("a", "2.50", "0.80"),
    ]);
    expect(folded.get("a")).toEqual({
      anticipationFee: "0.80",
      processingFee: "4.00",
    });
  });

  it("gives the same sum in whatever order the payments come", () => {
    const rows = [part("a", "1.50", "0.00"), part("a", "2.50", "0.80")];
    expect(foldPayments([...rows].reverse())).toEqual(foldPayments(rows));
  });

  it("makes only the fee that a payment does not know unknown", () => {
    const folded = foldPayments([
      part("a", null, "0.10"),
      part("a", "2.50", "0.80"),
    ]);
    expect(folded.get("a")).toEqual({
      anticipationFee: "0.90",
      processingFee: null,
    });
    const other = foldPayments([
      part("a", "1.00", null),
      part("a", "2.50", "0.80"),
    ]);
    expect(other.get("a")).toEqual({
      anticipationFee: null,
      processingFee: "3.50",
    });
  });

  it("adds three payments", () => {
    const folded = foldPayments([
      part("a", "0.10", "0.00"),
      part("a", "0.20", "0.00"),
      part("a", "0.30", "0.05"),
    ]);
    expect(folded.get("a")).toEqual({
      anticipationFee: "0.05",
      processingFee: "0.60",
    });
  });

  it("keeps the sales apart", () => {
    const folded = foldPayments([
      part("a", "1.50", "0.00"),
      part("b", null, "0.00"),
      part("a", "2.50", "0.00"),
      part("c", "7.00", "0.00"),
    ]);
    expect([...folded.keys()]).toEqual(["a", "b", "c"]);
    expect(folded.get("a")?.processingFee).toBe("4.00");
    expect(folded.get("b")?.processingFee).toBeNull();
    expect(folded.get("c")?.processingFee).toBe("7.00");
  });

  it("has nothing for a sale without a payment", () => {
    expect(foldPayments([]).get("a")).toBeUndefined();
  });
});

const PAYMENT_CTE = /payment_by_sale AS \(/;
const PAYMENT_COUNTED =
  /payment\.sale_id IN \(SELECT counted\.id FROM counted\)/;
const PAYMENT_GROUP = /GROUP BY payment\.sale_id/;
const PAYMENT_JOIN = /LEFT JOIN payment_by_sale AS payment ON/;
const LOOSE_PAYMENT_JOIN = /LEFT JOIN public\.sale_payments/;

describe("periodSummaryQuery: the payments are added up per sale before they join the sale", () => {
  const { sql } = new PgDialect().sqlToQuery(
    periodSummaryQuery("org", { from: "2026-10-01", to: "2026-10-31" })
  );

  it("reads only the payments of the counted sales", () => {
    expect(sql).toMatch(PAYMENT_CTE);
    expect(sql).toMatch(PAYMENT_COUNTED);
    expect(sql).toMatch(PAYMENT_GROUP);
  });

  it("joins the sale to the added-up payments, never to the rows", () => {
    expect(sql).toMatch(PAYMENT_JOIN);
    expect(sql).not.toMatch(LOOSE_PAYMENT_JOIN);
  });
});

function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

function dailySalesRows(from: string, count: number) {
  return Array.from({ length: count }, (_, index) => ({
    count: index + 1,
    date: addDays(from, index),
    net_cents: String(1000 * (index + 1)),
  }));
}

describe("readDailySales: the daily series of a period, refused before or after the statement", () => {
  const period = { from: "2026-09-01", to: "2026-09-05" };

  it("refuses a capability without the report, without running a statement", async () => {
    const { statements, transaction } = answering(
      dailySalesRows(period.from, 5)
    );
    const denied = {
      capability: "sale:create",
      organizationId: "org",
    } as unknown as TenantRequestIdentity;
    const refusal = readDailySales(transaction, denied, {
      from: "2026-09-05",
      to: "2026-09-01",
    });
    await expect(refusal).rejects.toBeInstanceOf(TenantAuthorizationError);
    await expect(refusal).rejects.toMatchObject({ code: "capability_denied" });
    expect(statements).toEqual([]);
  });

  it("reads with the goal capability too, which is also allowed the report", async () => {
    const { transaction } = answering(dailySalesRows(period.from, 5));
    const read = await readDailySales(
      transaction,
      {
        capability: "goal:manage",
        organizationId: "org",
      } as TenantRequestIdentity,
      period
    );
    expect(read.count).toHaveLength(5);
  });

  it.each([
    ["a date badly formed", { from: "2026-1-5", to: "2026-01-10" }],
    ["a last date badly formed", { from: "2026-01-05", to: "2026-1-10" }],
    ["a date that does not exist", { from: "2026-02-30", to: "2026-03-05" }],
    ["the end before the start", { from: "2026-09-05", to: "2026-09-04" }],
    [
      "one date above the daily limit",
      { from: "2026-01-01", to: addDays("2026-01-01", MAX_DAILY_SALES_DAYS) },
    ],
  ])(
    "refuses a period with %s, without running a statement",
    async (_, bad) => {
      const { statements, transaction } = answering([]);
      await expect(
        readDailySales(transaction, identity, bad)
      ).rejects.toBeInstanceOf(InvalidEconomicsPeriodError);
      expect(statements).toEqual([]);
    }
  );

  it("reads a period of exactly the daily limit", async () => {
    const limit = {
      from: "2026-01-01",
      to: addDays("2026-01-01", MAX_DAILY_SALES_DAYS - 1),
    };
    const { statements, transaction } = answering(
      dailySalesRows(limit.from, MAX_DAILY_SALES_DAYS)
    );
    const read = await readDailySales(transaction, identity, limit);
    expect(read.count).toHaveLength(MAX_DAILY_SALES_DAYS);
    expect(read.net).toHaveLength(MAX_DAILY_SALES_DAYS);
    expect(read.from).toBe(limit.from);
    expect(statements).toHaveLength(1);
  });

  it("reads a period of one date", async () => {
    const { transaction } = answering(dailySalesRows("2026-09-01", 1));
    const read = await readDailySales(transaction, identity, {
      from: "2026-09-01",
      to: "2026-09-01",
    });
    expect(read).toEqual({ count: [1], from: "2026-09-01", net: ["10.00"] });
  });

  it.each([
    ["fewer rows than dates", dailySalesRows(period.from, 4)],
    ["more rows than dates", dailySalesRows(period.from, 6)],
    ["no row", []],
    ["a first date that is not the start", dailySalesRows("2026-09-02", 5)],
  ])("refuses an answer with %s", async (_, rows) => {
    const { transaction } = answering(rows);
    await expect(
      readDailySales(transaction, identity, period)
    ).rejects.toBeInstanceOf(InvalidSaleFactError);
  });

  it("reads one statement and returns the counts and the net sales in the order of the rows", async () => {
    const { parameters, statements, transaction } = answering([
      { count: 2, date: "2026-09-01", net_cents: "12345" },
      { count: 0, date: "2026-09-02", net_cents: "0" },
      { count: 7, date: "2026-09-03", net_cents: "99" },
      { count: 1, date: "2026-09-04", net_cents: "100000" },
      { count: 3, date: "2026-09-05", net_cents: "5" },
    ]);
    const read = await readDailySales(
      transaction,
      {
        capability: "report:read",
        organizationId: "org-lida",
      } as TenantRequestIdentity,
      period
    );
    expect(read).toEqual({
      count: [2, 0, 7, 1, 3],
      from: "2026-09-01",
      net: ["123.45", "0.00", "0.99", "1000.00", "0.05"],
    });
    const expected = new PgDialect().sqlToQuery(
      dailySalesQuery("org-lida", period)
    );
    expect(statements).toEqual([expected.sql]);
    expect(parameters).toEqual([expected.params]);
    expect(expected.params).toContain("org-lida");
  });
});

describe("readPeriodSummary: the default limit of the period", () => {
  it("reads a period of exactly the default limit", async () => {
    const limit = {
      from: "2025-01-01",
      to: addDays("2025-01-01", MAX_ECONOMICS_PERIOD_DAYS - 1),
    };
    const { statements, transaction } = answering(
      monthRows("2026-12-11", [
        { date: "2025-01-01", days: 31, last_date: "2025-01-31" },
      ])
    );
    const outcome = await readPeriodSummary(transaction, identity, limit).then(
      () => null,
      (error: unknown) => error
    );
    expect(outcome).not.toBeInstanceOf(InvalidEconomicsPeriodError);
    expect(statements).toHaveLength(1);
  });

  it("refuses a period above the default limit, without running a statement", async () => {
    const { statements, transaction } = answering([]);
    await expect(
      readPeriodSummary(transaction, identity, {
        from: "2025-01-01",
        to: addDays("2025-01-01", MAX_ECONOMICS_PERIOD_DAYS),
      })
    ).rejects.toBeInstanceOf(InvalidEconomicsPeriodError);
    expect(statements).toEqual([]);
  });
});
