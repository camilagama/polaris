import { describe, expect, it } from "vitest";
import { unknownDaysFit } from "./home-kpis";

const daysOf = (unknown: number, total: number) => ({
  input: "cost" as const,
  month: null,
  total,
  unknown,
});

describe("unknownDaysFit at the edge of two digits", () => {
  it("keeps 99 days of a period on the line", () => {
    expect(unknownDaysFit(daysOf(5, 99))).toBe(true);
    expect(unknownDaysFit(daysOf(99, 99))).toBe(true);
  });

  it("sends a period of 100 days to the (i) even when few of its days have no cost", () => {
    expect(unknownDaysFit(daysOf(5, 100))).toBe(false);
    expect(unknownDaysFit(daysOf(1, 100))).toBe(false);
    expect(unknownDaysFit(daysOf(99, 100))).toBe(false);
  });
});
