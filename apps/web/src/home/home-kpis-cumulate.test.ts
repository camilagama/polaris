import { describe, expect, it } from "vitest";
import { cumulate, ticketOf } from "./home-kpis";

describe("cumulate", () => {
  it("keeps a running sum of the net sales and of the sales count", () => {
    const sums = cumulate([
      {
        date: "2026-10-01",
        netSales: "10.50",
        operatingResult: "1.00",
        salesCount: 2,
      },
      {
        date: "2026-10-02",
        netSales: "0.00",
        operatingResult: "0.00",
        salesCount: 0,
      },
      {
        date: "2026-10-03",
        netSales: "4.25",
        operatingResult: "-0.50",
        salesCount: 1,
      },
    ]);

    expect(sums).toEqual([
      { count: 2, net: 1050n, result: 100n },
      { count: 2, net: 1050n, result: 100n },
      { count: 3, net: 1475n, result: 50n },
    ]);
  });

  it.each([
    ["null", null],
    ["absent", undefined],
  ])(
    "turns the result to null at the first day whose result is %s and never brings it back",
    (_name, missing) => {
      const unknown =
        missing === undefined
          ? { date: "2026-10-02", netSales: "2.00", salesCount: 1 }
          : {
              date: "2026-10-02",
              netSales: "2.00",
              operatingResult: missing,
              salesCount: 1,
            };

      const sums = cumulate([
        {
          date: "2026-10-01",
          netSales: "1.00",
          operatingResult: "1.00",
          salesCount: 1,
        },
        unknown,
        {
          date: "2026-10-03",
          netSales: "3.00",
          operatingResult: "3.00",
          salesCount: 1,
        },
        {
          date: "2026-10-04",
          netSales: "4.00",
          operatingResult: "0.00",
          salesCount: 1,
        },
      ]);

      expect(sums.map((sum) => sum.result)).toEqual([100n, null, null, null]);
      expect(sums.map((sum) => sum.net)).toEqual([100n, 300n, 600n, 1000n]);
      expect(sums.map((sum) => sum.count)).toEqual([1, 2, 3, 4]);
    }
  );

  it("is empty for no days", () => {
    expect(cumulate([])).toEqual([]);
  });
});

describe("ticketOf", () => {
  it("is null without a sum or with no sales", () => {
    expect(ticketOf(undefined)).toBeNull();
    expect(ticketOf({ count: 0, net: 0n, result: 0n })).toBeNull();
  });

  it.each([
    [1000n, 3, 333n],
    [1001n, 2, 501n],
    [1000n, 4, 250n],
  ])("rounds %s cents over %s sales half up to %s", (net, count, expected) => {
    expect(ticketOf({ count, net, result: null })).toBe(expected);
  });
});
