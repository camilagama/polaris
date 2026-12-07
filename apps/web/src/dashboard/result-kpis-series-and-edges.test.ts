import { describe, expect, it } from "vitest";
import type { StoredDay } from "../lib/period-summary-cache";
import {
  comparisonPeriod,
  type ResultKpiCards,
  resultKpis,
} from "./result-kpis";
import { addDays } from "./result-period";

/** `count` days from `from`, each with R$ 50,00 of net sales in one sale and a result of R$ 40,00. */
function days(
  from: string,
  count: number,
  make: (index: number) => Partial<StoredDay> = () => ({})
): StoredDay[] {
  return Array.from({ length: count }, (_, index) => ({
    costs: "10.00",
    date: addDays(from, index),
    netSales: "50.00",
    operatingResult: "40.00",
    salesCount: 1,
    ...make(index),
  }));
}

const QUALITY = {
  anticipationFeesUnknown: 0,
  itemLinesWithUnknownCost: 0,
  processingFeesUnknown: 0,
};

const CARDS: ResultKpiCards = {
  marginPercent: "41.2",
  netSales: "1250.00",
  operatingResult: "1000.00",
  salesCount: 25,
  ticket: "50.00",
};
const OCTOBER = { from: "2026-10-01", to: "2026-10-31" };
const SEPTEMBER = { from: "2026-09-01", to: "2026-09-30" };

function readOf(
  daily: readonly StoredDay[],
  overrides: { cards?: ResultKpiCards; today?: string } = {}
) {
  return resultKpis({
    cards: overrides.cards ?? CARDS,
    daily,
    period: OCTOBER,
    previous: null,
    previousSales: null,
    quality: QUALITY,
    today: overrides.today ?? "2026-10-25",
  });
}

describe("the period the chips compare with, at its edges", () => {
  it("is the month before for a month that starts today", () => {
    expect(comparisonPeriod(OCTOBER, "2026-10-01")).toEqual(SEPTEMBER);
  });
});

describe("the sparklines of the cards of the Resultado", () => {
  it("draw the net sales, the result and the ticket in reais, accumulated up to each day", () => {
    const nets = ["40.00", "60.00", "80.00"];
    const results = ["30.00", "50.00", "70.00"];
    const kpis = readOf(
      days("2026-10-01", 31, (index) => ({
        netSales: nets[index] ?? "50.00",
        operatingResult: results[index] ?? "40.00",
      }))
    );

    expect(kpis.series.sales.slice(0, 3)).toEqual([40, 100, 180]);
    expect(kpis.series.result?.slice(0, 3)).toEqual([30, 80, 150]);
    expect(kpis.series.ticket.slice(0, 3)).toEqual([40, 50, 60]);
  });

  it("reads the ticket accumulated up to the day under the pointer, not the one of another day", () => {
    const nets = ["40.00", "60.00", "80.00"];
    const kpis = readOf(
      days("2026-10-01", 31, (index) => ({ netSales: nets[index] ?? "50.00" }))
    );

    expect(kpis.read(0).ticket.value).toBe("40.00");
    expect(kpis.read(1).ticket.value).toBe("50.00");
    expect(kpis.read(2).ticket.value).toBe("60.00");
  });

  it("draw the ticket of the first day that sold under the days before it", () => {
    const kpis = readOf(
      days("2026-10-01", 31, (index) =>
        index < 2
          ? { netSales: "0.00", operatingResult: "0.00", salesCount: 0 }
          : {}
      )
    );

    expect(kpis.series.ticket.slice(0, 4)).toEqual([50, 50, 50, 50]);
    expect(kpis.series.sales.slice(0, 3)).toEqual([0, 0, 50]);
  });
});

describe("the card of the sales of a month that ends today", () => {
  it("says no sale yet, not that the period had none, while the month is still open", () => {
    const cards: ResultKpiCards = {
      marginPercent: null,
      netSales: "0.00",
      operatingResult: "0.00",
      salesCount: 0,
      ticket: null,
    };
    const kpis = readOf(
      days("2026-10-01", 31, () => ({
        netSales: "0.00",
        operatingResult: "0.00",
        salesCount: 0,
      })),
      { cards, today: "2026-10-31" }
    );

    expect(kpis.read(null).sales.count).toBe("Nenhuma venda ainda");
    expect(kpis.read(5).sales.count).toBe("Sem vendas no período");
  });
});

describe("the result of days that are months and days", () => {
  it("is read by month when any entry is a month", () => {
    const kpis = resultKpis({
      cards: CARDS,
      daily: [
        {
          date: "2026-01-01",
          days: 31,
          netSales: "300.00",
          operatingResult: "100.00",
          salesCount: 6,
          to: "2026-01-31",
          unknownDays: 0,
        },
        ...days("2026-02-01", 3),
      ],
      period: { from: "2026-01-01", to: "2026-02-03" },
      previous: null,
      previousSales: null,
      quality: QUALITY,
      today: "2026-02-03",
    });

    expect(kpis.days).toHaveLength(4);
    expect(kpis.monthly).toBe(true);
  });

  it("is incomplete when a month says it has days with no cost, even if the month has a result", () => {
    const kpis = resultKpis({
      cards: CARDS,
      daily: [
        {
          date: "2026-09-01",
          days: 30,
          netSales: "100.00",
          operatingResult: "50.00",
          salesCount: 5,
          to: "2026-09-30",
          unknownDays: 2,
        },
      ],
      period: SEPTEMBER,
      previous: null,
      previousSales: null,
      quality: QUALITY,
      today: "2026-10-05",
    });

    expect(kpis.result).toMatchObject({
      kind: "incomplete",
      total: 30,
      unknown: 2,
    });
    expect(kpis.series.result).toBeNull();
  });

  it("is unsent when only one day lacks its result, not a sum of the days that have it", () => {
    const kpis = readOf(
      days("2026-10-01", 31).map((day) => {
        if (day.date !== "2026-10-10") {
          return day;
        }
        const { operatingResult: _lost, ...rest } = day;
        return rest;
      })
    );

    expect(kpis.result).toEqual({ kind: "unsent" });
    expect(kpis.series.result).toBeNull();
  });
});
