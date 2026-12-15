import { MONTHLY_SERIES_ABOVE_DAYS } from "@polaris/domain/economics/period-series";
import { describe, expect, it } from "vitest";
import { comparisonPeriod } from "./result-kpis";
import { addDays } from "./result-period";

/**
 * The longest range that still has chips on the cards: the same number of days just before it. One day longer groups
 * the chart by month and the cards have nothing to compare with.
 */

const TODAY = "2026-10-25";

/** A range of `days` days ending today. */
const ending = (days: number) => ({
  from: addDays(TODAY, -(days - 1)),
  to: TODAY,
});

describe("the comparison of a long range", () => {
  it("compares the longest range that is not grouped by month with the same number of days before it", () => {
    const period = ending(MONTHLY_SERIES_ABOVE_DAYS);
    expect(comparisonPeriod(period, TODAY)).toEqual({
      from: addDays(period.from, -MONTHLY_SERIES_ABOVE_DAYS),
      to: addDays(period.from, -1),
    });
  });

  it("has none for a range one day longer, which is grouped by month", () => {
    expect(
      comparisonPeriod(ending(MONTHLY_SERIES_ABOVE_DAYS + 1), TODAY)
    ).toBeNull();
  });
});
