import { describe, expect, it } from "vitest";
import { computeSegmentBounds } from "./highlight-segment-bounds";

/**
 * The band of the line that stays bright around the day under the pointer, or over the stretch dragged with the
 * mouse. Five days, drawn 100 px apart from x = 10.
 */
const DAYS = [1, 2, 3, 4, 5].map((day) => ({ date: new Date(2026, 9, day) }));

const bounds = (
  index: number | null,
  selection?: { active: boolean; startX: number; endX: number }
) =>
  computeSegmentBounds(
    DAYS,
    (date) => 10 + (date.getDate() - 1) * 100,
    (datum) => datum.date as Date,
    index === null ? null : { index },
    selection
  );

describe("the highlight band of a series", () => {
  it("is off while no day is read and nothing is dragged", () => {
    expect(bounds(null)).toMatchObject({ isActive: false });
  });

  it("runs from the day before to the day after the one under the pointer", () => {
    expect(bounds(2)).toEqual({ x: 110, width: 200, isActive: true });
  });

  it("starts at the first day on the first and on the second day", () => {
    expect(bounds(0)).toEqual({ x: 10, width: 100, isActive: true });
    expect(bounds(1)).toEqual({ x: 10, width: 200, isActive: true });
  });

  it("ends at the last day on the last day", () => {
    expect(bounds(4)).toEqual({ x: 310, width: 100, isActive: true });
  });

  it("is off for a day read well past the end of the data", () => {
    expect(bounds(9)).toMatchObject({ isActive: false });
  });

  it("covers the stretch dragged with the mouse", () => {
    expect(bounds(null, { active: true, startX: 40, endX: 260 })).toEqual({
      x: 40,
      width: 220,
      isActive: true,
    });
  });
});
