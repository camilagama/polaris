import { describe, expect, it } from "vitest";
import {
  buildHeatmapFillScale,
  type HeatmapLevelStyles,
} from "../bklit/charts/heatmap/heatmap-colors";
import { getHeatmapContributionLevel } from "../bklit/charts/heatmap/heatmap-utils";

const LEVELS = [0, 1, 2, 3, 4] as const;

const RAMP: HeatmapLevelStyles = [
  { color: "nivel-0", fillMode: "solid", pattern: "none" },
  { color: "nivel-1", fillMode: "solid", pattern: "none" },
  { color: "nivel-2", fillMode: "solid", pattern: "none" },
  { color: "nivel-3", fillMode: "solid", pattern: "none" },
  { color: "nivel-4", fillMode: "solid", pattern: "none" },
];

/**
 * The heatmap hands the level of the day (0 to 4) to the Bklit as the bin count, so the Bklit ladder has to be the
 * identity on 0..4 and the fill scale has to pick the style at that same index. The ramp here is the test's own, in the
 * shape of `LEVELS`; nothing is drawn.
 */
describe("the tone of each day of the rhythm map is the one of the level the Polaris computed (sales-heatmap.tsx:97, heatmap-cells.tsx:237)", () => {
  it.each(LEVELS)("the contribution level of %i is itself", (level) => {
    expect(getHeatmapContributionLevel(level)).toBe(level);
  });

  it.each(LEVELS)(
    "the fill scale paints level %i with the style of the same index",
    (level) => {
      expect(buildHeatmapFillScale(RAMP)(level)).toBe(`nivel-${level}`);
    }
  );

  it("the day with no sale or still to come, sent as 0, takes the style 0", () => {
    expect(buildHeatmapFillScale(RAMP)(0)).toBe("nivel-0");
  });
});
