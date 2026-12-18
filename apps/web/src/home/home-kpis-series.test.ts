import { describe, expect, it } from "vitest";
import {
  NO_SALES_IN_PERIOD,
  NO_SALES_UNTIL_DAY,
} from "../dashboard/dashboard-model";
import { type Cumulative, drawing, kpiSeries, noSalesText } from "./home-kpis";

const sum = (
  count: number,
  net: bigint,
  result: bigint | null
): Cumulative => ({
  count,
  net,
  result,
});

describe("kpiSeries", () => {
  it("leaves the result out when it is not known", () => {
    const series = kpiSeries([sum(1, 1000n, 400n)], false);

    expect(series.result).toBeNull();
    expect(series.sales).toEqual([10]);
  });

  it("draws the result when it is known", () => {
    const series = kpiSeries([sum(0, 0n, 0n), sum(1, 1000n, 400n)], true);

    expect(series.result).toEqual([0, 4]);
  });

  it("draws the days before the first sale at the first ticket, not at zero", () => {
    const series = kpiSeries(
      [sum(0, 0n, 0n), sum(0, 0n, 0n), sum(2, 5000n, 0n), sum(3, 6000n, 0n)],
      true
    );

    expect(series.ticket).toEqual([25, 25, 25, 20]);
  });

  it("draws a ticket of zero when there is no sale at all", () => {
    const series = kpiSeries([sum(0, 0n, 0n), sum(0, 0n, 0n)], true);

    expect(series.ticket).toEqual([0, 0]);
  });

  it("draws a result still unsummed as zero when it is known", () => {
    expect(kpiSeries([sum(1, 1000n, null)], true).result).toEqual([0]);
  });

  it("gives an empty series for no days", () => {
    expect(kpiSeries([], true)).toEqual({ result: [], sales: [], ticket: [] });
  });
});

describe("drawing", () => {
  it("turns cents into the number of the chart", () => {
    expect(drawing(12345n)).toBe(123.45);
  });
});

describe("noSalesText", () => {
  it("says only what is true of the day when it is read before the first sale", () => {
    expect(noSalesText(false, false, true)).toBe(NO_SALES_UNTIL_DAY);
  });

  it("says no sales in the period when the closed period has none", () => {
    expect(noSalesText(false, false, false)).toBe(NO_SALES_IN_PERIOD);
  });

  it("keeps the open period ahead of the day read before the first sale", () => {
    expect(noSalesText(true, false, true)).toBe("Nenhuma venda ainda");
  });

  it("says only returns when the period has no sale but has returns", () => {
    expect(noSalesText(false, true, false)).toBe("Só devoluções no período");
  });

  it("says still none while the period is open", () => {
    expect(noSalesText(true, false, false)).toBe("Nenhuma venda ainda");
  });
});
