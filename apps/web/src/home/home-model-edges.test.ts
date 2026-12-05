import { describe, expect, it } from "vitest";
import {
  chartValue,
  firstOfMonth,
  fullDate,
  noSaleCounted,
  salesCountText,
  shortDate,
} from "./home-model";

describe("firstOfMonth", () => {
  it.each([
    ["2026-10-18", "2026-10-01"],
    ["2026-12-31", "2026-12-01"],
    ["2026-01-05", "2026-01-01"],
    ["2026-02-01", "2026-02-01"],
  ])("%s starts the month on %s", (day, expected) => {
    expect(firstOfMonth(day)).toBe(expected);
  });
});

describe("shortDate and fullDate", () => {
  it("writes day/month", () => {
    expect(shortDate("2026-10-18")).toBe("18/10");
    expect(shortDate("2026-12-31")).toBe("31/12");
  });

  it("keeps the leading zero", () => {
    expect(shortDate("2026-01-05")).toBe("05/01");
    expect(fullDate("2026-01-05")).toBe("05/01/2026");
  });

  it("adds the year to the short date", () => {
    expect(fullDate("2026-10-18")).toBe("18/10/2026");
    expect(fullDate("2027-03-09")).toBe("09/03/2027");
  });
});

describe("chartValue", () => {
  it.each([
    ["1234.56", 1234.56],
    ["0.07", 0.07],
    ["0.00", 0],
    ["-5.50", -5.5],
    ["10.00", 10],
  ])("%s is drawn as %s", (netSales, expected) => {
    expect(chartValue(netSales)).toBe(expected);
  });
});

describe("salesCountText", () => {
  it.each([
    [0, "0 vendas"],
    [1, "1 venda"],
    [2, "2 vendas"],
    [999, "999 vendas"],
    [1000, "1.000 vendas"],
    [1250, "1.250 vendas"],
  ])("%s reads %s", (count, expected) => {
    expect(salesCountText(count)).toBe(expected);
  });
});

describe("noSaleCounted", () => {
  const side = (salesCount: number) =>
    ({ cards: { salesCount } }) as Parameters<typeof noSaleCounted>[0];

  it.each([
    [0, 0, true],
    [0, 3, false],
    [3, 0, false],
    [3, 3, false],
  ])("month %s and before %s gives %s", (month, before, expected) => {
    expect(noSaleCounted(side(month), side(before))).toBe(expected);
  });
});
