import { describe, expect, it } from "vitest";
import {
  buildYScalesFromDomains,
  groupLinesByYAxisId,
  normalizeYAxisId,
} from "./y-axis-scales";

/**
 * The series of the charts of the app name no axis: the blocks read the left scale for them, so it is on the left that
 * every series has to be grouped and scaled.
 */
const line = (dataKey: string) => ({
  dataKey,
  stroke: "var(--chart-5)",
  strokeWidth: 2,
});
const lines = [line("drawn"), line("drawnSecondary")];

describe("the vertical axis of series that name none", () => {
  it("is the left one", () => {
    expect(normalizeYAxisId()).toBe("left");
  });

  it("gathers every one of them", () => {
    expect([...groupLinesByYAxisId(lines)]).toEqual([["left", lines]]);
  });
});

describe("the vertical scale built from the domain of the axis", () => {
  const scales = buildYScalesFromDomains({
    domainsByAxis: { left: [0, 2200] },
    innerHeight: 100,
    lines,
  });

  it("puts zero at the foot of the plot and the top of the domain at its head", () => {
    expect(scales.left?.(0)).toBe(100);
    expect(scales.left?.(2200)).toBe(0);
  });
});
