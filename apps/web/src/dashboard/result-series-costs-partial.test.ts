import { describe, expect, it } from "vitest";
import type { StoredDay } from "../lib/period-summary-cache";
import { resultSeries } from "./result-series";

const day = (date: string, rest: Partial<StoredDay> = {}): StoredDay => ({
  costs: "0.00",
  date,
  netSales: "0.00",
  operatingResult: "0.00",
  salesCount: 0,
  ...rest,
});

const month = (
  date: string,
  to: string,
  rest: Partial<StoredDay> = {}
): StoredDay => day(date, { days: 1, to, unknownDays: 0, ...rest });

const withoutResult = ({
  operatingResult: _operatingResult,
  ...kept
}: StoredDay): StoredDay => kept;

const withoutCost = ({ costs: _costs, ...kept }: StoredDay): StoredDay => kept;

describe("the cost line when a day sends only half of what it needs", () => {
  it("does not draw the cost line when a day sends the cost without the result", () => {
    const series = resultSeries(
      [
        withoutResult(day("2026-10-01", { costs: "3.00" })),
        withoutResult(day("2026-10-02", { costs: "4.00" })),
      ],
      "2026-10-02"
    );

    expect(series.costsSent).toBe(false);
    expect(series.costsDrawn).toBe(false);
  });

  it("does not draw the cost line when a day sends the result without the cost", () => {
    const series = resultSeries(
      [
        withoutCost(day("2026-10-01", { operatingResult: "5.00" })),
        withoutCost(day("2026-10-02", { operatingResult: "6.00" })),
      ],
      "2026-10-02"
    );

    expect(series.costsSent).toBe(false);
    expect(series.costsDrawn).toBe(false);
  });
});

describe("the cost line of a long period", () => {
  it("draws the cost line when one month has an unknown cost and another a known one", () => {
    const series = resultSeries(
      [
        month("2026-09-01", "2026-09-30", {
          costs: null,
          operatingResult: null,
          unknownDays: 1,
        }),
        month("2026-10-01", "2026-10-02", {
          costs: "3.00",
          operatingResult: "1.00",
        }),
      ],
      "2026-10-02",
      { granularity: "month" }
    );

    expect(series.costsSent).toBe(true);
    expect(series.costsDrawn).toBe(true);
  });
});
