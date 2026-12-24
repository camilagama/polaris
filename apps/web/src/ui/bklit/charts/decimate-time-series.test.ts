import { describe, expect, it } from "vitest";
import {
  decimateTimeSeries,
  maxRenderPointsForWidth,
} from "./decimate-time-series";

/**
 * The series of a chart of the app has at most 62 days (a longer period comes added up by month), which is fewer points
 * than any plot asks to draw: what the chart draws is every day it was given.
 */
describe("a series that fits its plot", () => {
  const days = Array.from({ length: 62 }, (_, day) => ({ drawn: day * 10 }));

  it("is drawn whole, on the narrowest phone too", () => {
    expect(
      decimateTimeSeries(days, maxRenderPointsForWidth(200), ["drawn"])
    ).toEqual(days);
  });
});
