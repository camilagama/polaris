import { describe, expect, it } from "vitest";
import {
  computeHeatmapEnterFadeDelayMs,
  HEATMAP_DEFAULT_ENTER_DURATION_MS,
  HEATMAP_DEFAULT_ENTER_TRANSITION,
  resolveHeatmapEnterFadeDurationSec,
} from "./heatmap-animation";

/** The widest map of the Início: 26 weeks of 7 days. */
const CELLS = Array.from({ length: 26 * 7 }, (_, index) => ({
  column: Math.floor(index / 7),
  row: index % 7,
}));

/** When each cell is fully drawn, from the start of the entrance, composed as the cells do with no motion props. */
function cellEndsMs() {
  const fadeDurationSec = resolveHeatmapEnterFadeDurationSec(
    HEATMAP_DEFAULT_ENTER_TRANSITION,
    HEATMAP_DEFAULT_ENTER_DURATION_MS
  );
  return CELLS.map(
    ({ column, row }) =>
      computeHeatmapEnterFadeDelayMs({
        animationDurationMs: HEATMAP_DEFAULT_ENTER_DURATION_MS,
        column,
        enterStaggerScale: 1,
        fadeDurationSec,
        revealEpoch: 1,
        row,
      }) +
      Number(HEATMAP_DEFAULT_ENTER_TRANSITION.duration) * 1000
  );
}

describe("the entrance of the cells of the heat map", () => {
  it("lasts 1 600 ms, for the chart and for the fade of a cell", () => {
    expect(HEATMAP_DEFAULT_ENTER_DURATION_MS).toBe(1600);
    expect(HEATMAP_DEFAULT_ENTER_TRANSITION.duration).toBe(1.6);
  });

  it("has every cell fully drawn when the entrance ends", () => {
    const ends = cellEndsMs();
    expect(ends).toHaveLength(182);
    expect(Math.max(...ends)).toBeLessThanOrEqual(1600);
  });
});
