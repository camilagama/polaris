// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildHeatmapFillScale,
  type HeatmapLevelStyles,
} from "../bklit/charts/heatmap/heatmap-colors";
import { getHeatmapContributionLevel } from "../bklit/charts/heatmap/heatmap-utils";
import { type HeatmapDay, SalesHeatmap } from "./sales-heatmap";

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 120,
    parentRef: { current: null },
    resize: () => undefined,
    width: 300,
  }),
}));

const mounted: (() => void)[] = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

function mount(days: HeatmapDay[]) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(SalesHeatmap, {
        cell: 12,
        days,
        focus: null,
        gap: 3,
        onRead: () => undefined,
        still: true,
        tip: null,
        today: 0,
      })
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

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

  it("a day not known yet is drawn with the style 0 even when it carries a level, while a known day of that level keeps its own", () => {
    const days: HeatmapDay[] = [
      { date: "2026-11-01", known: true, level: 3 },
      { date: "2026-11-02", known: false, level: 3 },
    ];
    const container = mount(days);
    const fills = [
      ...container.querySelectorAll<SVGRectElement>(
        "rect[style*='cursor: pointer']"
      ),
    ].map((cell) => cell.getAttribute("fill"));
    expect(fills).toHaveLength(2);
    expect(fills).toEqual(["var(--heatmap-3)", "transparent"]);
  });
});
