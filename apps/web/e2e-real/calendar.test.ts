import { describe, expect, it } from "vitest";
import { resultAddress } from "../src/dashboard/result-period";
import {
  addDays,
  daysBetween,
  extremeTimeZone,
  isBeyondConfirmReach,
  isMonthEnd,
  localDate,
  monthEnd,
  monthStart,
  monthToTodayAddress,
  periodLabel,
  rangeLabel,
  SALES_LINK,
} from "./calendar";
import { last30DaysComparison } from "./last-30-days-comparison";

describe("the calendar of the e2e journeys", () => {
  it("always picks a zone whose date differs from UTC", () => {
    const start = Date.parse("2026-10-20T00:00:00Z");
    for (let minutes = 0; minutes < 24 * 60; minutes += 15) {
      const instant = start + minutes * 60_000;
      const zone = extremeTimeZone(instant);
      expect(
        localDate(instant, zone),
        `${new Date(instant).toISOString()} ${zone}`
      ).not.toBe(localDate(instant, "UTC"));
    }
  });

  it("shifts months and days by the calendar", () => {
    expect(monthStart("2026-12-31", 1)).toBe("2027-01-01");
    expect(monthStart("2026-01-15", -1)).toBe("2025-12-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("finds the end of a month and the days between two dates", () => {
    expect(monthEnd(ymd(2026, 11, 12))).toBe(ymd(2026, 11, 30));
    expect(monthEnd(ymd(2026, 12, 1))).toBe(ymd(2026, 12, 31));
    expect(monthEnd(ymd(2027, 2, 3))).toBe(ymd(2027, 2, 28));
    expect(monthEnd(ymd(2028, 2, 3))).toBe(ymd(2028, 2, 29));
    expect(isMonthEnd(ymd(2026, 11, 30))).toBe(true);
    expect(isMonthEnd(ymd(2026, 11, 29))).toBe(false);
    expect(daysBetween(ymd(2026, 10, 31), ymd(2026, 11, 30))).toBe(30);
  });
});

/** A date written from its parts: these are inputs of a calculation, not fixtures that a screen compares with the clock. */
function ymd(year: number, month: number, dayOfMonth: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(dayOfMonth).padStart(2, "0")}`;
}

/** The days of the month the journeys must hold on: the 1st, the end of February, the 29th, 30th, 31st and the 30th of a month of 30 days. */
const EDGE_DAYS = [
  ymd(2026, 12, 1),
  ymd(2027, 2, 28),
  ymd(2028, 2, 29),
  ymd(2026, 12, 29),
  ymd(2026, 12, 30),
  ymd(2026, 12, 31),
  ymd(2026, 11, 30),
] as const;

/** Every day from 1 January 2026 to 31 December 2028. */
function everyDay(): string[] {
  const days: string[] = [];
  for (
    let current = ymd(2026, 1, 1);
    current <= ymd(2028, 12, 31);
    current = addDays(current, 1)
  ) {
    days.push(current);
  }
  return days;
}

/** The server takes a sale up to 30 calendar days back, by its real clock (`testNow()`, the start of the attempt). */
const SERVER_WINDOW_DAYS = 30;

describe("the dates the month journeys seed, at the edges of the month", () => {
  const noonAt = (day: string) => Date.parse(`${day}T15:00:00.000Z`);

  it.each(EDGE_DAYS)(
    "%s: a sale confirmed with its own date is always inside the server window",
    (today) => {
      const t0 = noonAt(today);
      const lastEnd = addDays(monthStart(today), -1);
      const dates = [
        lastEnd,
        addDays(lastEnd, -1),
        monthStart(today),
        addDays(today, -10),
        addDays(today, -31),
      ];
      for (const day of dates) {
        if (!isBeyondConfirmReach(noonAt(day), t0)) {
          expect(
            daysBetween(day, today),
            `${day} a partir de ${today}, com um dia de folga para a meia-noite`
          ).toBeLessThan(SERVER_WINDOW_DAYS);
        }
      }
    }
  );

  it("moves to SQL the last day of the month before from the 29th on, and only then", () => {
    const beyond = (today: string) =>
      isBeyondConfirmReach(
        noonAt(addDays(monthStart(today), -1)),
        noonAt(today)
      );
    expect(beyond(ymd(2026, 12, 1))).toBe(false);
    expect(beyond(ymd(2027, 2, 28))).toBe(false);
    expect(beyond(ymd(2026, 12, 28))).toBe(false);
    expect(beyond(ymd(2026, 12, 29))).toBe(true);
    expect(beyond(ymd(2026, 12, 30))).toBe(true);
    expect(beyond(ymd(2026, 12, 31))).toBe(true);
    expect(beyond(ymd(2026, 11, 30))).toBe(true);
  });

  it("the sale 31 days back is among the days the chips of the last 30 days read, on every day of three years", () => {
    for (const today of everyDay()) {
      const range = last30DaysComparison(today);
      const sold = addDays(today, -31);
      expect(
        sold >= range.from && sold <= range.to,
        `${today}: ${sold} em ${range.from} a ${range.to}`
      ).toBe(true);
    }
  });

  it("the sale 30 days back is not among the days the chips read on the last day of a month of 30 days, which is why it is not the one used", () => {
    const outside = everyDay().filter((today) => {
      const range = last30DaysComparison(today);
      const sold = addDays(today, -30);
      return sold < range.from || sold > range.to;
    });
    expect(outside).toContain(ymd(2026, 11, 30));
    expect(outside.every((today) => isMonthEnd(today))).toBe(true);
    expect(outside.every((today) => monthEnd(today).endsWith("-30"))).toBe(
      true
    );
  });
});

describe("the days the chips of the last 30 days compare with, as the Resultado reads them", () => {
  it.each([
    [
      "the last day of a month of 30 days: the first 30 days of the month before",
      ymd(2026, 11, 30),
      ymd(2026, 10, 1),
      ymd(2026, 10, 30),
    ],
    [
      "the last day of a month of 31 days: the 30 days that end the day before",
      ymd(2026, 12, 31),
      ymd(2026, 11, 2),
      ymd(2026, 12, 1),
    ],
    [
      "the last day of February: the 30 days that end the day before",
      ymd(2027, 2, 28),
      ymd(2026, 12, 31),
      ymd(2027, 1, 29),
    ],
    [
      "the middle of a month: the 30 days that end the day before",
      ymd(2026, 11, 15),
      ymd(2026, 9, 17),
      ymd(2026, 10, 16),
    ],
    [
      "the turn of the year: the 30 days that end the day before",
      ymd(2027, 1, 5),
      ymd(2026, 11, 7),
      ymd(2026, 12, 6),
    ],
    [
      "the first day of a year",
      ymd(2027, 1, 1),
      ymd(2026, 11, 3),
      ymd(2026, 12, 2),
    ],
  ] as const)("%s", (_name, today, from, to) => {
    expect(last30DaysComparison(today)).toEqual({ from, to });
  });
});

describe("the name of the sales card link, whichever day of the month it is", () => {
  const month = (today: string) => {
    const label = rangeLabel(monthStart(today), today);
    return { label, name: `Ver as 3 vendas de ${label} no Histórico` };
  };

  it.each([
    ["the 1st: a single day, with its year", ymd(2026, 12, 1), "01/12/2026"],
    ["the 2nd", ymd(2026, 12, 2), "01/12 a 02/12"],
    ["the middle of the month", ymd(2026, 12, 15), "01/12 a 15/12"],
    ["the last day of a month of 30 days", ymd(2026, 11, 30), "01/11 a 30/11"],
    ["the last day of February", ymd(2028, 2, 29), "01/02 a 29/02"],
  ] as const)("%s", (_name, today, label) => {
    const read = month(today);
    expect(read.label).toBe(label);
    expect(SALES_LINK.exec(read.name)?.[1]).toBe("3");
  });

  it("does not take the link of one sale nor another text", () => {
    expect(SALES_LINK.test("Ver a venda de 01/12/2026 no Histórico")).toBe(
      false
    );
    expect(SALES_LINK.test("Ver as 3 vendas de 01/12 a 15/12")).toBe(false);
  });
});

describe("the label of last month as the period button writes it, whichever day of the year it is", () => {
  const lastMonth = (today: string) => {
    const from = monthStart(today, -1);
    const to = addDays(monthStart(today), -1);
    return { from, label: periodLabel(from, to, today), to };
  };

  it.each([
    ["the 15th of March: February, no year", ymd(2026, 3, 15), "01/02 a 28/02"],
    [
      "the 1st of January: December of the year before, the year on both sides",
      ymd(2027, 1, 1),
      "01/12/2026 a 31/12/2026",
    ],
    [
      "the 31st of January: the same",
      ymd(2027, 1, 31),
      "01/12/2026 a 31/12/2026",
    ],
    [
      "the 1st of December: November, no year",
      ymd(2026, 12, 1),
      "01/11 a 30/11",
    ],
    ["a leap February", ymd(2028, 3, 1), "01/02 a 29/02"],
  ] as const)("%s", (_name, today, label) => {
    const read = lastMonth(today);
    expect(read.label).toBe(label);
    expect(
      SALES_LINK.exec(`Ver as 3 vendas de ${read.label} no Histórico`)?.[1]
    ).toBe("3");
  });

  it("writes the year of a range that ends in the year of today but starts in the one before", () => {
    expect(
      periodLabel(ymd(2026, 12, 20), ymd(2027, 1, 10), ymd(2027, 1, 10))
    ).toBe("20/12/2026 a 10/01/2027");
  });

  it("writes a day alone with its year and a month of this year without it", () => {
    expect(periodLabel(ymd(2027, 1, 1), ymd(2027, 1, 1), ymd(2027, 1, 1))).toBe(
      "01/01/2027"
    );
    expect(
      periodLabel(ymd(2027, 1, 1), ymd(2027, 1, 31), ymd(2027, 1, 15))
    ).toBe("01/01 a 31/01");
  });
});

describe("the address of the Resultado on the month to today, whichever day it is", () => {
  const nothing = { ate: null, de: null, periodo: null };
  const last30 = { ate: null, de: null, periodo: "30-dias" };
  const year = { ate: null, de: null, periodo: "este-ano" };
  const range = (from: string, to: string) => ({
    ate: to,
    de: from,
    periodo: null,
  });

  it.each([
    ["30/12: the 30 days are the month to today", ymd(2026, 12, 30), last30],
    ["31/12: the whole month, the default", ymd(2026, 12, 31), nothing],
    ["01/01: the year to today", ymd(2027, 1, 1), year],
    ["15/01: the year to today", ymd(2027, 1, 15), year],
    ["30/01: the 30 days come before the year", ymd(2027, 1, 30), last30],
    ["31/01: the month comes before the year", ymd(2027, 1, 31), nothing],
    ["28/02, the last day of February", ymd(2027, 2, 28), nothing],
    [
      "28/02 of a leap year: a range",
      ymd(2028, 2, 28),
      range(ymd(2028, 2, 1), ymd(2028, 2, 28)),
    ],
    ["29/02, the last day of February", ymd(2028, 2, 29), nothing],
    ["30/11, the last day of a month of 30 days", ymd(2026, 11, 30), nothing],
  ] as const)("%s", (_name, today, address) => {
    expect(monthToTodayAddress(today)).toEqual(address);
  });

  it("is the address the screen writes, on every day from December 2026 to the end of 2028", () => {
    const days = everyDay().filter((day) => day >= ymd(2026, 12, 1));
    expect(days.at(-1)).toBe(ymd(2028, 12, 31));
    for (const today of days) {
      const period = { from: monthStart(today), to: today };
      const written = new URL(
        resultAddress(period, today),
        "https://polaris.invalid"
      );
      const expected = Object.entries(monthToTodayAddress(today)).filter(
        ([, value]) => value !== null
      );
      expect(written.pathname, today).toBe("/dashboard");
      expect(Object.fromEntries(written.searchParams), today).toEqual(
        Object.fromEntries(expected)
      );
    }
  });
});
