import { describe, expect, it } from "vitest";
import { dayReading, monthKpis } from "./home-kpis";

interface Day {
  date: string;
  netSales: string;
  operatingResult?: string | null;
  salesCount: number;
}

type Pick = (date: string) => Partial<Omit<Day, "date">> | undefined;

/** Every day from `from` to `to`; `pick` overrides the default (no sale, no result field). */
function days(from: string, to: string, pick: Pick = () => undefined): Day[] {
  const result: Day[] = [];
  for (
    let moment = Date.parse(`${from}T00:00:00Z`);
    moment <= Date.parse(`${to}T00:00:00Z`);
    moment += 86_400_000
  ) {
    const date = new Date(moment).toISOString().slice(0, 10);
    result.push({ date, netSales: "0.00", salesCount: 0, ...pick(date) });
  }
  return result;
}

// A Sunday: the four Sundays before it are the ones the weekday mean reads
const TODAY = "2026-10-25";

describe("the Vendas hoje card when the four weekdays before it sold but netted nothing", () => {
  it("says there is no mean to compare with, and draws no percent", () => {
    const netted = new Set([
      "2026-09-27",
      "2026-10-04",
      "2026-10-11",
      "2026-10-18",
    ]);
    const before = days("2026-09-01", "2026-09-30", (date) =>
      netted.has(date) ? { salesCount: 1 } : undefined
    );
    const month = days("2026-10-01", "2026-10-31", (date) => {
      if (date === TODAY) {
        return { netSales: "10.00", salesCount: 1 };
      }
      return netted.has(date) ? { salesCount: 1 } : undefined;
    });

    const reading = dayReading(before, month, TODAY, TODAY);

    expect(reading.help).toBe(
      "Vendas líquidas de hoje. Sem média dos 4 domingos anteriores para comparar."
    );
    expect(reading.value).toBe("10.00");
    expect(reading.delta).toBeNull();
  });
});

describe("the result of a month whose copy lacks the result of one day", () => {
  const cards = {
    netSales: "500.00",
    operatingResult: "125.00",
    salesCount: 25,
    ticket: "20.00",
  };
  const costs = {
    anticipationFeesUnknown: 0,
    itemLines: 25,
    itemLinesWithUnknownCost: 0,
    processingFeesUnknown: 0,
  };

  it("is unsent when only one of the days has no result field, not a sum of the other days", () => {
    const september = days("2026-09-01", "2026-09-30", () => ({
      netSales: "10.00",
      operatingResult: "4.00",
      salesCount: 1,
    }));
    const october = days("2026-10-01", "2026-10-31", (date) =>
      date === "2026-10-10"
        ? { netSales: "20.00", salesCount: 1 }
        : { netSales: "20.00", operatingResult: "5.00", salesCount: 1 }
    );

    const kpis = monthKpis(september, october, TODAY, cards, costs);

    expect(kpis.result).toEqual({ kind: "unsent" });
  });
});
