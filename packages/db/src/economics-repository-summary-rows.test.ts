import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import {
  dailySalesQuery,
  periodSummaryQuery,
  readPeriodSummary,
} from "./economics-repository";
import type {
  TenantRequestIdentity,
  TenantRequestTransaction,
} from "./tenant-transaction";

const EXPENSE_ALIAS = /\bpublic\.expenses AS (\w+)/g;
const KNOWN_KINDS = /adjustment\.kind NOT IN \(([^)]+)\)/;
const DISCOUNT_KIND = /adjustment\.kind = '(\w+)'/;
const ADDITION_KINDS = /adjustment\.kind IN \(([^)]+)\)/;
const QUOTED = /'(\w+)'/g;
const WHITESPACE = /\s/;

const identity = {
  capability: "report:read",
  organizationId: "org",
} as TenantRequestIdentity;

const PERIOD = { from: "2026-10-01", to: "2026-10-31" };
const dialect = new PgDialect();

function answering(rows: readonly Record<string, unknown>[]) {
  const parameters: unknown[] = [];
  const transaction = {
    execute: (statement: Parameters<PgDialect["sqlToQuery"]>[0]) => {
      parameters.push(...dialect.sqlToQuery(statement).params);
      return Promise.resolve({ rows });
    },
  } as unknown as TenantRequestTransaction;
  return { parameters, transaction };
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

const october = Array.from({ length: 31 }, (_, index) => ({
  ...ZERO_ROW,
  date: `2026-10-${String(index + 1).padStart(2, "0")}`,
}));

describe("readPeriodSummary: what the rows of the database become", () => {
  it("takes the anticipation fee and the linked expense off the margin and the result", async () => {
    const [first, ...rest] = october;
    const { transaction } = answering([
      {
        ...first,
        anticipation: "300",
        gross: "10000",
        linked: "200",
        linked_count: 1,
        sales: 1,
      },
      ...rest,
    ]);

    const read = await readPeriodSummary(transaction, identity, PERIOD);

    expect(read.result.anticipationFees).toBe("3.00");
    expect(read.result.linkedExpenses).toBe("2.00");
    expect(read.result.contributionMargin).toBe("95.00");
    expect(read.result.estimatedOperatingResult).toBe("95.00");
    expect(read.daily[0]).toMatchObject({
      costs: "5.00",
      operatingResult: "95.00",
    });
  });

  it("says a ranked product was deleted only when the database says so", async () => {
    const [first, ...rest] = october;
    const ranked = (productId: string, deleted: boolean) => ({
      deleted,
      name: productId,
      netCents: "1000",
      productId,
      quantity: 1,
    });
    const { transaction } = answering([
      {
        ...first,
        top_products: JSON.stringify([
          ranked("kept", false),
          ranked("gone", true),
        ]),
      },
      ...rest,
    ]);

    const read = await readPeriodSummary(transaction, identity, PERIOD, {
      topProducts: 5,
    });

    expect(
      read.topProducts?.map(({ deleted, productId }) => [productId, deleted])
    ).toEqual([
      ["kept", false],
      ["gone", true],
    ]);
  });

  it("cuts the monthly series by the instant the caller gives, not by the clock of the process", async () => {
    const asOf = "2026-10-31T23:59:59.000Z";
    const { parameters, transaction } = answering([
      {
        ...ZERO_ROW,
        after_today: false,
        date: PERIOD.from,
        days: 31,
        last_date: PERIOD.to,
        today: PERIOD.to,
        unknown_days: 0,
      },
    ]);

    await readPeriodSummary(transaction, identity, PERIOD, {
      asOf,
      granularity: "month",
    });

    expect(parameters).toContain(asOf);
  });
});

const statements = {
  dailySalesQuery: dailySalesQuery("org", PERIOD),
  periodSummaryQuery: periodSummaryQuery("org", PERIOD, 3),
  "periodSummaryQuery by month": periodSummaryQuery("org", PERIOD, 3, {
    asOf: "2026-10-15T12:00:00.000Z",
  }),
};

describe("periodSummaryQuery: the expenses it adds up", () => {
  it.each(["periodSummaryQuery", "periodSummaryQuery by month"] as const)(
    "leaves the voided expenses out of every read of them (%s)",
    (name) => {
      const { sql } = dialect.sqlToQuery(statements[name]);
      const aliases = [...sql.matchAll(EXPENSE_ALIAS)];
      const reads = sql.split("FROM public.expenses AS ").slice(1);

      expect(aliases).toHaveLength(2);
      expect(reads).toHaveLength(2);
      for (const read of reads) {
        const [alias] = read.split(WHITESPACE, 1);
        const body = read.slice(0, read.indexOf("GROUP BY"));
        expect(body).toContain(`AND ${alias}.voided_at IS NULL`);
      }
    }
  );
});

describe("the adjustments of a sale in the statements of a period", () => {
  const kindsIn = (list: string | undefined) =>
    [...(list ?? "").matchAll(QUOTED)].map(([, kind]) => kind as string);

  it.each(Object.keys(statements) as (keyof typeof statements)[])(
    "sums every kind it accepts, as a discount or as an addition (%s)",
    (name) => {
      const { sql } = dialect.sqlToQuery(statements[name]);
      const known = kindsIn(KNOWN_KINDS.exec(sql)?.[1]);
      const summed = [
        DISCOUNT_KIND.exec(sql)?.[1],
        ...kindsIn(ADDITION_KINDS.exec(sql)?.[1]),
      ];

      expect(known.sort()).toEqual([
        "discount",
        "freight",
        "payment_surcharge",
        "surcharge",
      ]);
      expect(summed.sort()).toEqual(known);
    }
  );
});
