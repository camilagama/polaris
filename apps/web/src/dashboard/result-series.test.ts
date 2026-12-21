import { Money } from "@polaris/domain/money/money";
import { describe, expect, it } from "vitest";
import { MASKED_MONEY, MASKED_SPOKEN } from "../lib/hidden-values";
import type { StoredDay } from "../lib/period-summary-cache";
import type { PeriodChain, PeriodQuality } from "./dashboard-model";
import {
  axisMoney,
  bestMark,
  bestRow,
  bestRowText,
  chartMoneyFormats,
  costParts,
  costSeries,
  costsKnown,
  costsSent,
  costText,
  hasAnyValue,
  hasSurcharges,
  moneyText,
  readingNote,
  resultSeries,
  supportParts,
  unknownDaysCount,
} from "./result-series";

/** The days of `from` to `to`, each built by `make(date)`. */
function days(
  from: string,
  to: string,
  make: (date: string, index: number) => Partial<StoredDay> = () => ({})
): StoredDay[] {
  const out: StoredDay[] = [];
  const start = Date.parse(`${from}T00:00:00.000Z`);
  const count =
    Math.round((Date.parse(`${to}T00:00:00.000Z`) - start) / 86_400_000) + 1;
  for (let index = 0; index < count; index += 1) {
    const date = new Date(start + index * 86_400_000)
      .toISOString()
      .slice(0, 10);
    out.push({
      costs: "0.00",
      date,
      netSales: "0.00",
      operatingResult: "0.00",
      salesCount: 0,
      ...make(date, index),
    });
  }
  return out;
}

/** The days as an older server or copy sends them: no cost and no result of the day. */
const withoutCosts = (list: StoredDay[]): StoredDay[] =>
  list.map(({ date, netSales, salesCount }) => ({
    date,
    netSales,
    salesCount,
  }));

/**
 * The days as the server sends a long period (`granularity` "month"): one entry per calendar month up to today, the
 * ends cut, `costs` and the result null when a day of the month is, and the days after today apart. The same rule the
 * gate `period-summary-sql` proves on the server.
 */
function serverMonths(daily: readonly StoredDay[], today: string) {
  const add = (values: ReadonlyArray<string | null | undefined>) => {
    if (values.some((value) => value === undefined)) {
      return;
    }
    return values.some((value) => value === null) ? null : sum(values);
  };
  const bucket = (members: StoredDay[]): StoredDay => {
    const first = members[0] as StoredDay;
    const costs = add(members.map((day) => day.costs));
    const operatingResult = add(members.map((day) => day.operatingResult));
    return {
      date: first.date,
      days: members.length,
      netSales: sum(members.map((day) => day.netSales)),
      salesCount: members.reduce((total, day) => total + day.salesCount, 0),
      to: (members.at(-1) as StoredDay).date,
      unknownDays: members.filter((day) => day.costs === null).length,
      ...(costs === undefined ? {} : { costs }),
      ...(operatingResult === undefined ? {} : { operatingResult }),
      ...(members.every((day) => day.operatingExpenses !== undefined)
        ? {
            operatingExpenses: sum(members.map((day) => day.operatingExpenses)),
          }
        : {}),
    };
  };
  const months = new Map<string, StoredDay[]>();
  for (const day of daily.filter((entry) => entry.date <= today)) {
    const key = day.date.slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), day]);
  }
  const later = daily.filter((day) => day.date > today);
  return {
    daily: [...months.values()].map(bucket),
    granularity: "month" as const,
    ...(later.length > 0 ? { afterToday: bucket(later) } : {}),
  };
}

/** The series of the screen for a long period, from the server's months. */
function longSeries(daily: readonly StoredDay[], today: string) {
  const months = serverMonths(daily, today);
  return resultSeries(months.daily, today, months);
}

const sum = (values: ReadonlyArray<string | null | undefined>) =>
  values
    .reduce(
      (total, value) => total.add(Money.from(value ?? "0.00")),
      Money.fromMinorUnits(0n)
    )
    .toString();

/** The sentences that support the chart as one line: the count of unknown days, then the tail; null with neither. */
function supportText(...args: Parameters<typeof supportParts>): string | null {
  const { count, tail } = supportParts(...args);
  const parts = [count, tail].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(" ") : null;
}

describe("the label of a daily row", () => {
  it("writes the day before the month, as 18/10 for 2026-10-18", () => {
    const [row] = resultSeries(
      days("2026-10-18", "2026-10-18"),
      "2026-10-18"
    ).rows;
    expect(row?.label).toBe("18/10");
  });
});

describe("the total of the costs only exists when every day has its cost (AC-9)", () => {
  it("is known when every day carries costs and the result of the day as money", () => {
    expect(costsKnown(days("2026-10-01", "2026-10-07"))).toBe(true);
  });

  it("is not known when one day is unknown (null), in either field", () => {
    expect(
      costsKnown(
        days("2026-10-01", "2026-10-07", (date) =>
          date === "2026-10-04" ? { costs: null, operatingResult: null } : {}
        )
      )
    ).toBe(false);
    expect(
      costsKnown(
        days("2026-10-01", "2026-10-07", (date) =>
          date === "2026-10-04" ? { operatingResult: null } : {}
        )
      )
    ).toBe(false);
  });

  it("is not known for an older server or copy, with no costs at all (undefined)", () => {
    const old = withoutCosts(days("2026-10-01", "2026-10-07"));
    expect(costsKnown(old)).toBe(false);
    expect(costsSent(old)).toBe(false);
  });

  it("is not known nor sent when only some days have the field", () => {
    const [first, ...rest] = days("2026-10-01", "2026-10-07");
    const mixed = [...withoutCosts([first as StoredDay]), ...rest];
    expect(costsKnown(mixed)).toBe(false);
    expect(costsSent(mixed)).toBe(false);
  });

  it("is sent, though not known, when a day is unknown (null)", () => {
    const daily = days("2026-10-01", "2026-10-03", (date) =>
      date === "2026-10-02" ? { costs: null, operatingResult: null } : {}
    );
    expect(costsSent(daily)).toBe(true);
    expect(costsKnown(daily)).toBe(false);
  });

  it("is not drawn with no days at all", () => {
    expect(costsKnown([])).toBe(false);
  });

  it("says 'sem custo informado' for an unknown day and never 0,00", () => {
    expect(costText(null, "cost")).toBe("sem custo informado");
    expect(costText(undefined, "cost")).toBe("sem custo informado");
    expect(costText("0.00", "cost")).toBe("R$ 0,00");
    expect(costText("2050.00", "cost")).toBe("R$ 2.050,00");
  });
});

/** The days of October up to the 25th with the costs of `unknown` (day numbers) unknown, as the server sends them. */
function october(unknown: readonly number[], to = "2026-10-25") {
  return days("2026-10-01", to, (_date, index) =>
    unknown.includes(index + 1)
      ? {
          costs: null,
          netSales: "40.00",
          operatingResult: null,
          salesCount: 1,
        }
      : {
          costs: `${10 + index}.00`,
          netSales: "50.00",
          operatingResult: `${40 - index}.00`,
          salesCount: 1,
        }
  );
}

describe("a day with an unknown cost is hatched and breaks the cost line only on itself (AC-9, emenda de 25/10)", () => {
  it("draws the cost line with the unknown days in the middle, at the start and at the end, and counts them", () => {
    for (const unknown of [[12], [1], [25], [1, 12, 25]]) {
      const series = resultSeries(october(unknown), "2026-10-25");
      expect(series.costsDrawn).toBe(true);
      expect(series.costsSent).toBe(true);
      expect(series.days).toEqual({
        month: null,
        total: 25,
        unknown: unknown.length,
      });
    }
  });

  it("never turns an unknown cost into a number in what the drawing gets: the day is null, the others are their cost", () => {
    const series = resultSeries(october([1, 12, 13, 25]), "2026-10-25");
    const costs = costSeries(series.rows);
    expect(costs).toHaveLength(25);
    for (const [index, value] of costs.entries()) {
      if ([0, 11, 12, 24].includes(index)) {
        expect(value, `day ${index + 1}`).toBeNull();
      } else {
        expect(value, `day ${index + 1}`).toBe(10 + index);
      }
    }
    // no zero in place of an unknown day, anywhere
    expect(costs.filter((value) => value === 0)).toEqual([]);
  });

  it("keeps the unknown days null across a change of period (the series a new period hands to the drawing)", () => {
    // the drawing is given the new series as a whole: what a day was in the period before never leaks into it
    const before = costSeries(resultSeries(october([]), "2026-10-25").rows);
    const after = costSeries(resultSeries(october([3, 4]), "2026-10-25").rows);
    expect(before.every((value) => typeof value === "number")).toBe(true);
    expect(after[2]).toBeNull();
    expect(after[3]).toBeNull();
    const month = costSeries(
      longSeries(
        [...october([3], "2026-10-31"), ...days("2026-11-01", "2027-01-05")],
        "2027-01-05"
      ).rows
    );
    // grouped by month, a month with an unknown day is unknown as a whole
    expect(month[0]).toBeNull();
    expect(month.slice(1).every((value) => typeof value === "number")).toBe(
      true
    );
  });

  it("draws no cost line when no day is known, and still counts the days", () => {
    const series = resultSeries(
      october(Array.from({ length: 25 }, (_, index) => index + 1)),
      "2026-10-25"
    );
    expect(series.costsDrawn).toBe(false);
    expect(series.costsSent).toBe(true);
    expect(series.days).toEqual({ month: null, total: 25, unknown: 25 });
    expect(costSeries(series.rows).every((value) => value === null)).toBe(true);
    expect(hasAnyValue(series.rows, false)).toBe(true);
  });

  it("draws no cost line and counts no unknown day for a copy that never sent the costs", () => {
    const series = resultSeries(withoutCosts(october([])), "2026-10-25");
    expect(series.costsDrawn).toBe(false);
    expect(series.costsSent).toBe(false);
    expect(series.days.unknown).toBe(0);
    expect(costSeries(series.rows).every((value) => value === null)).toBe(true);
  });

  it("counts only the days up to today", () => {
    const series = resultSeries(october([28], "2026-10-31"), "2026-10-25");
    expect(series.days).toEqual({ month: null, total: 25, unknown: 0 });
  });
});

describe("the series ends at today and keeps what comes after (AC-6, AC-10)", () => {
  it("draws only the days up to today, never the days to come as zero", () => {
    const series = resultSeries(days("2026-10-01", "2026-10-31"), "2026-10-23");
    expect(series.rows).toHaveLength(23);
    expect(series.rows.at(-1)?.key).toBe("2026-10-23");
    expect(series.grouped).toBe(false);
  });

  it("keeps a day with no sale and no cost as a zero in the series, never a gap", () => {
    const series = resultSeries(days("2026-10-01", "2026-10-05"), "2026-10-05");
    expect(series.rows.map((row) => row.netSales)).toEqual([
      "0.00",
      "0.00",
      "0.00",
      "0.00",
      "0.00",
    ]);
  });

  it("sums the expenses of the days after today into one line for the table, so that the table adds up", () => {
    const daily = days("2026-10-01", "2026-10-31", (date) => {
      if (date === "2026-10-23") {
        return {
          costs: "100.00",
          netSales: "300.00",
          operatingResult: "200.00",
          salesCount: 2,
        };
      }
      if (date === "2026-10-31") {
        return { costs: "1800.00", operatingResult: "-1800.00" };
      }
      return {};
    });
    const series = resultSeries(daily, "2026-10-23");
    expect(series.afterToday).toBe("1800.00");
    // what the table lists plus what comes after is the whole period's cost
    expect(
      sum([...series.rows.map((row) => row.costs), series.afterToday])
    ).toBe(sum(daily.map((day) => day.costs)));
  });

  it("has no line after today when the period ends today, or when nothing is due after it", () => {
    expect(
      resultSeries(days("2026-10-01", "2026-10-23"), "2026-10-23").afterToday
    ).toBeNull();
    expect(
      resultSeries(days("2026-10-01", "2026-10-31"), "2026-10-23").afterToday
    ).toBeNull();
  });

  it("never adds the known costs when a day is unknown: no line after today either", () => {
    const daily = days("2026-10-01", "2026-10-31", (date) => {
      if (date === "2026-10-05") {
        return { costs: null, operatingResult: null };
      }
      return date === "2026-10-31" ? { costs: "1800.00" } : {};
    });
    const series = resultSeries(daily, "2026-10-23");
    expect(series.days.unknown).toBe(1);
    expect(series.afterToday).toBeNull();
  });

  it("shows nothing for a period that starts after today", () => {
    expect(
      resultSeries(days("2026-11-01", "2026-11-30"), "2026-10-23").rows
    ).toEqual([]);
  });
});

describe("a day with no sale carries its cost as an expense without a sale (AC-8, AC-11)", () => {
  it("names the expense of a day with no sale and no other part in the cost", () => {
    const series = resultSeries(
      days("2026-10-01", "2026-10-05", (date) =>
        date === "2026-10-05"
          ? { costs: "1800.00", operatingResult: "-1800.00" }
          : {}
      ),
      "2026-10-31"
    );
    const row = series.rows.at(-1);
    expect(row?.expenses).toBe("1800.00");
    expect(readingNote(row, "cost", "2026")).toBe(
      "inclui R$ 1.800,00 de despesas do período"
    );
  });

  it("does not split the cost of a day that had sales: no third part in the reading", () => {
    const series = resultSeries(
      days("2026-10-01", "2026-10-05", (date) =>
        date === "2026-10-05"
          ? {
              costs: "2050.00",
              netSales: "320.00",
              operatingResult: "-1730.00",
              salesCount: 4,
            }
          : {}
      ),
      "2026-10-31"
    );
    expect(series.rows.at(-1)?.expenses).toBeNull();
    expect(readingNote(series.rows.at(-1), "cost", "2026")).toBeNull();
    expect(readingNote(undefined, "cost", "2026")).toBeNull();
  });

  it("has no expense on a day with no sale and no cost", () => {
    const series = resultSeries(days("2026-10-01", "2026-10-02"), "2026-10-31");
    expect(series.rows.every((row) => row.expenses === null)).toBe(true);
  });
});

describe("the expenses of the day come from the server when it sends them (operatingExpenses)", () => {
  it("names the expense of a day that also had sales: the rent on a day of R$ 320,00", () => {
    const series = resultSeries(
      days("2026-10-01", "2026-10-05", (date) =>
        date === "2026-10-05"
          ? {
              costs: "2050.00",
              netSales: "320.00",
              operatingExpenses: "1800.00",
              operatingResult: "-1730.00",
              salesCount: 4,
            }
          : { operatingExpenses: "0.00" }
      ),
      "2026-10-31"
    );
    const row = series.rows.at(-1);
    expect(row?.expenses).toBe("1800.00");
    expect(readingNote(row, "cost", "2026")).toBe(
      "inclui R$ 1.800,00 de despesas do período"
    );
    // a day with no expense says nothing
    expect(series.rows[0]?.expenses).toBeNull();
  });

  it("names the expense of a day whose cost is unknown (null): the server fills it anyway", () => {
    const series = resultSeries(
      days("2026-10-01", "2026-10-02", (date) =>
        date === "2026-10-02"
          ? {
              costs: null,
              operatingExpenses: "90.00",
              operatingResult: null,
              salesCount: 1,
            }
          : { operatingExpenses: "0.00" }
      ),
      "2026-10-31"
    );
    expect(series.rows.at(-1)?.expenses).toBe("90.00");
    // the line is drawn on the known day and broken on this one (AC-9)
    expect(series.costsDrawn).toBe(true);
    expect(costSeries(series.rows)).toEqual([0, null]);
  });

  it("trusts the server's zero over the cost of a day with no sale", () => {
    const series = resultSeries(
      days("2026-10-01", "2026-10-02", (date) =>
        date === "2026-10-02"
          ? { costs: "40.00", operatingExpenses: "0.00", salesCount: 0 }
          : {}
      ),
      "2026-10-31"
    );
    expect(series.rows.at(-1)?.expenses).toBeNull();
  });
});

describe("long periods come by month from the server, used as they come (AC-7)", () => {
  /** A year, every day selling R$ 10,10 with a cost of R$ 4,05 and a result of R$ 6,05. */
  const year = days("2026-01-01", "2026-12-31", () => ({
    costs: "4.05",
    netSales: "10.10",
    operatingResult: "6.05",
    salesCount: 1,
  }));

  it("groups a period above 62 days into at most 13 months", () => {
    const series = longSeries(year, "2026-12-31");
    expect(series.grouped).toBe(true);
    expect(series.rows).toHaveLength(12);
    expect(series.rows[0]).toMatchObject({
      key: "2026-01",
      label: "jan",
      tableLabel: "janeiro de 2026",
    });
    expect(series.rows[11]?.label).toBe("dez");
  });

  it("groups only what the server sent by month: a series by date stays by date, whatever its length", () => {
    expect(
      resultSeries(days("2026-09-01", "2026-11-02"), "2026-11-02").grouped
    ).toBe(false);
    expect(
      longSeries(days("2026-09-01", "2026-11-02"), "2026-11-02").grouped
    ).toBe(true);
  });

  it("names a month cut by the period or by today with its days, and a whole one by its name", () => {
    const series = longSeries(
      days("2026-03-15", "2026-06-10", () => ({ salesCount: 1 })),
      "2026-06-10"
    );
    expect(series.rows.map((row) => row.tableLabel)).toEqual([
      "março de 2026, de 15 a 31",
      "abril de 2026",
      "maio de 2026",
      "junho de 2026, de 1 a 10",
    ]);
    expect(series.days).toEqual({ month: null, total: 88, unknown: 0 });
  });

  it("counts the unknown days of the months and says them in the reading of the month, never a cost of zero (AC-9, AC-11)", () => {
    const series = longSeries(
      days("2026-01-01", "2026-03-31", (date) =>
        date === "2026-02-10" || date === "2026-02-11"
          ? { costs: null, operatingExpenses: "0.00", operatingResult: null }
          : {
              costs: "1.00",
              operatingExpenses: date === "2026-02-20" ? "1.00" : "0.00",
            }
      ),
      "2026-03-31"
    );
    expect(series.days).toEqual({ month: "fevereiro", total: 28, unknown: 2 });
    expect(readingNote(series.rows[1], "cost", "2026")).toBe(
      "fevereiro: 2 de 28 dias sem custo informado · inclui R$ 1,00 de despesas do período"
    );
    expect(readingNote(series.rows[0], "cost", "2026")).toBeNull();
  });

  it("keeps the line after today from the server's days after today, and none when a month is unknown (AC-9, AC-10)", () => {
    const crossing = days("2026-09-20", "2026-12-18", (date) =>
      date === "2026-11-20"
        ? { costs: "300.00", operatingExpenses: "300.00" }
        : {}
    );
    const series = longSeries(crossing, "2026-11-04");
    expect(series.rows.map((row) => row.key)).toEqual([
      "2026-09",
      "2026-10",
      "2026-11",
    ]);
    expect(series.rows.at(-1)?.tableLabel).toBe("novembro de 2026, de 1 a 4");
    expect(series.afterToday).toBe("300.00");
    const unknown = longSeries(
      crossing.map((day) =>
        day.date === "2026-10-02"
          ? { ...day, costs: null, operatingResult: null }
          : day
      ),
      "2026-11-04"
    );
    expect(unknown.afterToday).toBeNull();
  });

  it("adds up to the total of the days, to the cent, in sales, costs and result", () => {
    const series = longSeries(year, "2026-12-31");
    expect(sum(series.rows.map((row) => row.netSales))).toBe(
      sum(year.map((day) => day.netSales))
    );
    expect(sum(series.rows.map((row) => row.costs))).toBe(
      sum(year.map((day) => day.costs))
    );
    expect(sum(series.rows.map((row) => row.operatingResult))).toBe(
      sum(year.map((day) => day.operatingResult))
    );
    // January has 31 days: 31 x 10.10, exact where a float would drift
    expect(series.rows[0]?.netSales).toBe("313.10");
    expect(series.rows[0]?.salesCount).toBe(31);
  });

  it("turns the year: a period from December into January has two months, in order", () => {
    const series = longSeries(days("2025-12-01", "2026-02-15"), "2026-02-15");
    expect(series.rows.map((row) => row.key)).toEqual([
      "2025-12",
      "2026-01",
      "2026-02",
    ]);
    expect(series.rows[0]?.tableLabel).toBe("dezembro de 2025");
    expect(series.rows[2]?.salesCount).toBe(0);
  });

  it("cuts the last month at today and keeps the rest for the line after today", () => {
    const daily = days("2026-01-01", "2026-12-31", (date) =>
      date === "2026-12-31" ? { costs: "500.00" } : { costs: "1.00" }
    );
    const series = longSeries(daily, "2026-10-15");
    expect(series.rows.at(-1)?.key).toBe("2026-10");
    expect(series.rows.at(-1)?.netSales).toBe("0.00");
    // the days after today cost 16 days of October + 30 + 31 of the end of the year, the last one 500.00
    expect(series.afterToday).toBe(
      sum(
        daily.filter((day) => day.date > "2026-10-15").map((day) => day.costs)
      )
    );
  });

  it("is unknown in a month with one unknown day, and the unknown is not summed", () => {
    const { rows } = longSeries(
      days("2026-01-01", "2026-03-31", (date) =>
        date === "2026-02-10"
          ? { costs: null, operatingResult: null }
          : { costs: "1.00" }
      ),
      "2026-03-31"
    );
    expect(rows[0]?.costs).toBe("31.00");
    expect(rows[1]?.costs).toBeNull();
    expect(rows[1]?.operatingResult).toBeNull();
    expect(rows[2]?.costs).toBe("31.00");
  });

  it("has no cost in a month made of days that never sent one", () => {
    const { rows } = longSeries(
      withoutCosts(days("2026-01-01", "2026-03-31")),
      "2026-03-31"
    );
    expect(rows.every((row) => row.costs === undefined)).toBe(true);
  });
});

describe("the best day and the numbers written above the drawing (AC-5)", () => {
  const series = resultSeries(
    days("2026-10-01", "2026-10-05", (date) => {
      if (date === "2026-10-03") {
        return { netSales: "412.50", salesCount: 3 };
      }
      return date === "2026-10-04" ? { netSales: "412.50", salesCount: 2 } : {};
    }),
    "2026-10-31"
  );

  it("is the first day with the highest net sales", () => {
    expect(bestRow(series.rows)?.key).toBe("2026-10-03");
    expect(bestRowText(series)).toBe("Melhor dia: 03/10, R$ 412,50");
  });

  it("marks the best day and no other, and the best month for the long periods", () => {
    expect(series.rows.map((_, index) => bestMark(series, index))).toEqual([
      null,
      null,
      "melhor dia",
      null,
      null,
    ]);
    const long = longSeries(
      days("2026-01-01", "2026-12-31", (date) =>
        date.startsWith("2026-05") ? { netSales: "10.00" } : {}
      ),
      "2026-12-31"
    );
    expect(long.rows.filter((_, i) => bestMark(long, i) !== null)).toHaveLength(
      1
    );
    expect(bestMark(long, 4)).toBe("melhor mês");
  });

  it("marks no day when nothing sold", () => {
    const quiet = resultSeries(days("2026-10-01", "2026-10-05"), "2026-10-31");
    expect(quiet.rows.map((_, index) => bestMark(quiet, index))).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it("is a month for the long periods", () => {
    const long = longSeries(
      days("2026-01-01", "2026-12-31", (date) =>
        date.startsWith("2026-05") ? { netSales: "10.00" } : {}
      ),
      "2026-12-31"
    );
    expect(bestRowText(long)).toBe("Melhor mês: maio, R$ 310,00");
  });

  it("is none when nothing sold", () => {
    const quiet = resultSeries(days("2026-10-01", "2026-10-05"), "2026-10-31");
    expect(bestRow(quiet.rows)).toBeNull();
    expect(bestRowText(quiet)).toBeNull();
    expect(hasAnyValue(quiet.rows, true)).toBe(false);
  });

  it("counts a day of costs only as a drawing when the cost line is drawn", () => {
    const costly = resultSeries(
      days("2026-10-01", "2026-10-05", (date) =>
        date === "2026-10-02" ? { costs: "50.00" } : {}
      ),
      "2026-10-31"
    );
    expect(hasAnyValue(costly.rows, true)).toBe(true);
    expect(hasAnyValue(costly.rows, false)).toBe(false);
  });
});

const chain: PeriodChain = {
  anticipationFees: "10.00",
  cogs: "1712.40",
  commercialSurcharges: "0.00",
  contributionMargin: "0.00",
  discounts: "0.00",
  estimatedOperatingResult: "223.55",
  grossProfit: "0.00",
  grossSales: "0.00",
  linkedExpenses: "61.55",
  netSales: "3841.10",
  operatingExpenses: "1735.40",
  processingFees: "98.20",
  returns: "0.00",
};

const completeQuality: PeriodQuality = {
  anticipationFeesUnknown: 0,
  itemLines: 4,
  itemLinesWithUnknownCost: 0,
  level: "complete",
  linkedExpenses: 1,
  missing: [],
  operatingExpenses: 2,
  processingFeesUnknown: 0,
  salesCount: 3,
};

const drawnAll = {
  costsDrawn: true,
  costsSent: true,
  days: { month: null, total: 25, unknown: 0 },
  grouped: false,
  missing: "cost" as const,
};
const drawnSome = {
  costsDrawn: true,
  costsSent: true,
  days: { month: null, total: 25, unknown: 3 },
  grouped: false,
  missing: "cost" as const,
};
const drawnNone = {
  costsDrawn: false,
  costsSent: true,
  days: { month: null, total: 25, unknown: 25 },
  grouped: false,
  missing: "cost" as const,
};
const notSent = {
  costsDrawn: false,
  costsSent: false,
  days: { month: null, total: 25, unknown: 0 },
  grouped: false,
  missing: "cost" as const,
};
const withFreight = { ...chain, commercialSurcharges: "12.00" };

describe("the sentence that supports the chart (AC-11, texto do Petković de 26/10 00:41)", () => {
  it("1. no unknown day, no surcharge: the difference between the lines is the result of the day", () => {
    expect(supportText(drawnAll, chain)).toBe(
      "Custos: CMV e taxas no dia da venda; despesas sem venda, na competência. A diferença entre as duas linhas é o resultado estimado do dia."
    );
  });

  it("2. no unknown day, a surcharge: says the lines are not the result, the equality would not hold", () => {
    expect(hasSurcharges(withFreight)).toBe(true);
    expect(supportText(drawnAll, withFreight)).toBe(
      "Custos: CMV e taxas no dia da venda; despesas sem venda, na competência. Com acréscimos nas vendas, a diferença entre as linhas não é o resultado do dia."
    );
  });

  it("3. unknown days, no surcharge: the count first, the equality only on the days without the hatch", () => {
    expect(supportText(drawnSome, chain)).toBe(
      "3 de 25 dias sem custo informado. Custos: CMV e taxas no dia da venda; despesas sem venda, na competência. A diferença entre as duas linhas é o resultado estimado do dia nos dias sem hachura."
    );
  });

  it("4. unknown days, a surcharge: the count first, then the sentence that the lines are not the result", () => {
    expect(supportText(drawnSome, withFreight)).toBe(
      "3 de 25 dias sem custo informado. Custos: CMV e taxas no dia da venda; despesas sem venda, na competência. Com acréscimos nas vendas, a diferença entre as linhas não é o resultado do dia."
    );
  });

  it("5. no known day: the count and the competence only, with no equality (there are no two lines)", () => {
    const text =
      "25 de 25 dias sem custo informado. Despesas do período entram no dia da competência.";
    expect(supportText(drawnNone, chain)).toBe(text);
    expect(supportText(drawnNone, withFreight)).toBe(text);
  });

  it("by month, the equality and the table sentence say month and months, the count stays in days", () => {
    const byMonth = { ...drawnSome, grouped: true };
    expect(supportText({ ...drawnAll, grouped: true }, chain)).toBe(
      "Custos: CMV e taxas no dia da venda; despesas sem venda, na competência. A diferença entre as duas linhas é o resultado estimado do mês."
    );
    expect(supportText(byMonth, chain)).toBe(
      "3 de 25 dias sem custo informado. Custos: CMV e taxas no dia da venda; despesas sem venda, na competência. A diferença entre as duas linhas é o resultado estimado do mês nos meses sem hachura."
    );
    expect(supportText(byMonth, withFreight)).toBe(
      "3 de 25 dias sem custo informado. Custos: CMV e taxas no dia da venda; despesas sem venda, na competência. Com acréscimos nas vendas, a diferença entre as linhas não é o resultado do mês."
    );
  });

  it("says one day in the singular", () => {
    expect(
      supportText(
        {
          costsDrawn: false,
          costsSent: true,
          days: { month: null, total: 1, unknown: 1 },
          grouped: false,
          missing: "cost" as const,
        },
        chain
      )
    ).toBe(
      "1 de 1 dia sem custo informado. Despesas do período entram no dia da competência."
    );
  });

  it("says nothing when the costs of the days were not sent", () => {
    expect(supportText(notSent, chain)).toBeNull();
    expect(supportText(notSent, withFreight)).toBeNull();
  });

  it("counts a negative surcharge as one too", () => {
    expect(hasSurcharges({ ...chain, commercialSurcharges: "-3.00" })).toBe(
      true
    );
    expect(hasSurcharges(chain)).toBe(false);
  });
});

describe("the parts of the cost (AC-12)", () => {
  it("adds up the cost of goods, the fees and the expenses to the cost of the period", () => {
    const { parts, total } = costParts(chain, completeQuality);
    expect(parts.map((part) => [part.id, part.value])).toEqual([
      ["goods", "1712.40"],
      ["fees", "108.20"],
      ["expenses", "1796.95"],
    ]);
    expect(total).toBe("3617.55");
    expect(sum(parts.map((part) => part.value))).toBe(total);
  });

  it("is the sum of the costs of the days, with and without a commercial surcharge in the period", () => {
    // sales 3841.10, result 223.55 with no surcharge: the costs are what separates them
    const noSurcharge = Money.from("3841.10")
      .subtract(Money.from("223.55"))
      .toString();
    expect(costParts(chain, completeQuality).total).toBe(noSurcharge);
    // with a surcharge of 12.00 the result is 12.00 higher and the cost does not move: surcharges do not reduce it
    const withSurcharge = {
      ...chain,
      commercialSurcharges: "12.00",
      estimatedOperatingResult: "235.55",
    };
    expect(costParts(withSurcharge, completeQuality).total).toBe(
      costParts(chain, completeQuality).total
    );
  });

  it("marks as incomplete the part that has an unknown input, and only that part", () => {
    const goods = costParts(chain, {
      ...completeQuality,
      itemLinesWithUnknownCost: 3,
    });
    expect(goods.parts.map((part) => part.incomplete)).toEqual([
      true,
      false,
      false,
    ]);
    const fees = costParts(chain, {
      ...completeQuality,
      processingFeesUnknown: 1,
    });
    expect(fees.parts.map((part) => part.incomplete)).toEqual([
      false,
      true,
      false,
    ]);
    const anticipation = costParts(chain, {
      ...completeQuality,
      anticipationFeesUnknown: 2,
    });
    expect(anticipation.parts.map((part) => part.incomplete)).toEqual([
      false,
      true,
      false,
    ]);
    expect(
      costParts(chain, completeQuality).parts.every((part) => !part.incomplete)
    ).toBe(true);
  });

  it("with no cost of the goods known has no goods and no total, and keeps the fees and the expenses", () => {
    // the server's CMV is zero for lack of data: the other parts are not the whole cost
    const none = costParts(
      { ...chain, cogs: "0.00" },
      { ...completeQuality, itemLinesWithUnknownCost: 4, level: "partial" }
    );
    expect(none.total).toBeNull();
    expect(
      none.parts.map((part) => [part.id, part.value, part.incomplete])
    ).toEqual([
      ["goods", null, true],
      ["fees", "108.20", false],
      ["expenses", "1796.95", false],
    ]);
  });

  it("with a partial cost of the goods keeps the goods and the total", () => {
    const partial = costParts(chain, {
      ...completeQuality,
      itemLinesWithUnknownCost: 3,
    });
    expect(partial.total).toBe("3617.55");
    expect(partial.parts[0]?.value).toBe("1712.40");
  });
});

describe("the text of a value in the drawing", () => {
  it("writes the axis with the unit left to the top line", () => {
    expect(axisMoney(500)).toBe("500");
    expect(axisMoney(1250)).toBe("1.250");
    expect(axisMoney(12_500)).toBe("12,5 mil");
    expect(axisMoney(1_000_000)).toBe("1 mi");
  });

  it("writes a value of the reading as exact BRL", () => {
    expect(moneyText(2050)).toBe("R$ 2.050,00");
    expect(moneyText(0.1 + 0.2)).toBe("R$ 0,30");
  });

  it("hides the axis, the reading and the value when the values are hidden", () => {
    const hidden = chartMoneyFormats(true);
    expect(hidden.formatValue(1234)).toBe(MASKED_MONEY);
    expect(hidden.formatSpoken(1234)).toBe(MASKED_SPOKEN);
    expect(hidden.formatAxis(1234)).toBe("");
    expect(chartMoneyFormats(true).formatValue).toBe(hidden.formatValue);

    const shown = chartMoneyFormats(false);
    expect(shown.formatValue(1234)).toBe(moneyText(1234));
    expect(shown.formatSpoken(1234)).toBe(moneyText(1234));
    expect(shown.formatAxis(1234)).toBe(axisMoney(1234));
  });
});

describe("what an unknown day lacks: the cost, or only the fee (RES-T2)", () => {
  const known = (date: string, extra: Partial<StoredDay> = {}): StoredDay => ({
    costs: "10.00",
    date,
    netSales: "50.00",
    operatingExpenses: "0.00",
    operatingResult: "40.00",
    salesCount: 1,
    ...extra,
  });
  const unknownDay = (date: string): StoredDay =>
    known(date, { costs: null, operatingResult: null });

  it("says the words of the cost by default and the words of the fee when asked", () => {
    expect(costText(null, "cost")).toBe("sem custo informado");
    expect(costText(null, "fee")).toBe("sem taxa informada");
    expect(costText("2050.00", "fee")).toBe("R$ 2.050,00");
    expect(
      unknownDaysCount({ input: "cost", month: null, total: 25, unknown: 3 })
    ).toBe("3 de 25 dias sem custo informado");
    expect(
      unknownDaysCount({ input: "fee", month: null, total: 1, unknown: 1 })
    ).toBe("1 de 1 dia sem taxa informada");
  });

  it("names the month before the count of its days", () => {
    expect(
      unknownDaysCount({
        input: "fee",
        month: "novembro",
        total: 7,
        unknown: 1,
      })
    ).toBe("novembro: 1 de 7 dias sem taxa informada");
  });

  it("starts the month with a capital only when the count opens its sentence", () => {
    const november = {
      input: "cost",
      month: "novembro",
      total: 7,
      unknown: 1,
    } as const;
    expect(unknownDaysCount(november, true)).toBe(
      "Novembro: 1 de 7 dias sem custo informado"
    );
    expect(unknownDaysCount(november)).toBe(
      "novembro: 1 de 7 dias sem custo informado"
    );
    expect(
      unknownDaysCount({ ...november, month: "setembro de 2025" }, true)
    ).toBe("Setembro de 2025: 1 de 7 dias sem custo informado");
    expect(unknownDaysCount({ ...november, month: null }, true)).toBe(
      "1 de 7 dias sem custo informado"
    );
  });

  it("carries what is missing in the series, the cost when nothing says otherwise", () => {
    const daily = [known("2026-10-01"), unknownDay("2026-10-02")];
    expect(resultSeries(daily, "2026-10-31").missing).toBe("cost");
    expect(resultSeries(daily, "2026-10-31", { missing: "fee" }).missing).toBe(
      "fee"
    );
  });

  it("says the fee in the sentence of the chart", () => {
    const series = resultSeries(
      [known("2026-10-01"), unknownDay("2026-10-02")],
      "2026-10-31",
      { missing: "fee" }
    );
    expect(supportParts(series, chain).count).toBe(
      "1 de 2 dias sem taxa informada."
    );
  });

  it("names the one month that has the unknown days in a period by month, with the days of that month", () => {
    const month = (
      date: string,
      to: string,
      length: number,
      unknownDays: number
    ) =>
      known(date, {
        costs: unknownDays > 0 ? null : "10.00",
        days: length,
        operatingResult: unknownDays > 0 ? null : "40.00",
        to,
        unknownDays,
      });
    const one = resultSeries(
      [
        month("2026-09-01", "2026-09-30", 30, 0),
        month("2026-11-01", "2026-11-07", 7, 1),
      ],
      "2026-11-07",
      { granularity: "month", missing: "fee" }
    );
    expect(one.days).toEqual({ month: "novembro", total: 7, unknown: 1 });
    expect(supportParts(one, chain).count).toBe(
      "Novembro: 1 de 7 dias sem taxa informada."
    );
    const two = resultSeries(
      [
        month("2026-09-01", "2026-09-30", 30, 2),
        month("2026-11-01", "2026-11-07", 7, 1),
      ],
      "2026-11-07",
      { granularity: "month" }
    );
    expect(two.days).toEqual({ month: null, total: 37, unknown: 3 });
  });

  it("names the month in the reading of a month point, in the words of the fee too", () => {
    const series = resultSeries(
      [
        known("2026-11-01", {
          costs: null,
          days: 7,
          operatingResult: null,
          to: "2026-11-07",
          unknownDays: 1,
        }),
      ],
      "2026-11-07",
      { granularity: "month", missing: "fee" }
    );
    expect(readingNote(series.rows[0], "fee", "2026")).toBe(
      "novembro: 1 de 7 dias sem taxa informada"
    );
  });
});

describe("the reading of a month of another year carries the year", () => {
  const month = (date: string, to: string, unknownDays: number): StoredDay => ({
    costs: unknownDays > 0 ? null : "10.00",
    date,
    days: Number(to.slice(8, 10)),
    netSales: "50.00",
    operatingExpenses: "0.00",
    operatingResult: unknownDays > 0 ? null : "40.00",
    salesCount: 1,
    to,
    unknownDays,
  });
  const series = resultSeries(
    [
      month("2025-12-01", "2025-12-31", 31),
      month("2026-01-01", "2026-01-31", 0),
      month("2026-02-01", "2026-02-10", 0),
    ],
    "2026-02-10",
    { granularity: "month" }
  );

  it("says dezembro de 2025 for the month of last year, like the count of the cards", () => {
    expect(readingNote(series.rows[0], "cost", "2026")).toBe(
      "dezembro de 2025: 31 de 31 dias sem custo informado"
    );
    expect(series.days.month).toBe("dezembro de 2025");
  });

  it("says only the month name for a month of this year", () => {
    const thisYear = resultSeries(
      [month("2026-02-01", "2026-02-10", 2)],
      "2026-02-10",
      { granularity: "month" }
    );
    expect(readingNote(thisYear.rows[0], "cost", "2026")).toBe(
      "fevereiro: 2 de 10 dias sem custo informado"
    );
    expect(readingNote(thisYear.rows[0], "cost", "2027")).toBe(
      "fevereiro de 2026: 2 de 10 dias sem custo informado"
    );
  });
});
