import { describe, expect, it } from "vitest";
import {
  buildSparklineAreaPath,
  buildSparklineLinePath,
  computeSparklineDomain,
  computeSparklineLayout,
  interpolateSparklineLayout,
  resolveSparklinePadding,
  type SparklineLayout,
  sparklineIndexAtX,
} from "./sparkline-geometry";

/**
 * The geometry of the miniature inside a card with a number. The box here is 100 by 32 pixels (a card measures its own),
 * with the 4 pixels of padding of the area sparkline, so the drawing runs from x 4 to 96 and from y 4 to 28.
 */
const WIDTH = 100;
const HEIGHT = 32;
const PADDING = resolveSparklinePadding(undefined, 4);

/** As the area sparkline lays its values out: `yDomain: [0]` is a sum, drawn from zero. */
const layoutOf = (values: number[], yDomain: [number?] = []) =>
  computeSparklineLayout(values, {
    domain: computeSparklineDomain(values, { includeZero: false, yDomain }),
    height: HEIGHT,
    kind: "point",
    padding: PADDING,
    width: WIDTH,
  });

const places = (layout: SparklineLayout) =>
  layout.points.map(({ x, y }) => [x, y]);

describe("the box of the sparkline", () => {
  it("keeps the same padding on the four sides", () => {
    expect(PADDING).toEqual({ bottom: 4, left: 4, right: 4, top: 4 });
  });

  it("runs from the first to the last value across it, the lowest at the bottom and the highest at the top", () => {
    expect(places(layoutOf([30, 10, 20]))).toEqual([
      [4, 4],
      [50, 28],
      [96, 16],
    ]);
  });

  it("starts at zero for a sum, so a small fall does not look like a drop to nothing", () => {
    expect(layoutOf([30, 15], [0]).points.map((point) => point.y)).toEqual([
      4, 16,
    ]);
  });

  it("draws a series that does not move as a line through the middle", () => {
    expect(places(layoutOf([5, 5, 5]))).toEqual([
      [4, 16],
      [50, 16],
      [96, 16],
    ]);
  });

  it("puts the only value of a period in the middle", () => {
    expect(places(layoutOf([5]))).toEqual([[50, 16]]);
  });
});

describe("the line and the fill under it", () => {
  const layout = layoutOf([10, 30, 20]);

  it("has a line through the values", () => {
    expect(buildSparklineLinePath(layout.points, "linear")).toBe(
      "M4,28L50,4L96,16"
    );
  });

  it("has a fill closed on the baseline", () => {
    expect(buildSparklineAreaPath(layout.points, "linear", 28)).toBe(
      "M4,28L50,4L96,16L96,28L50,28L4,28Z"
    );
  });

  it("has a fill whose upper edge is the curve of the line", () => {
    expect(
      buildSparklineAreaPath(layout.points, "monotone", layout.baselineY)
    ).toContain(buildSparklineLinePath(layout.points, "monotone"));
  });

  it("fills from the lowest value when every value is above zero", () => {
    expect(layout.baselineY).toBe(28);
  });

  it("fills from the zero line when some value is negative", () => {
    expect(layoutOf([-10, 30, 10]).baselineY).toBe(22);
  });
});

describe("the day read under the pointer", () => {
  const options = {
    count: 30,
    kind: "point" as const,
    padding: PADDING,
    width: WIDTH,
  };
  const step = 92 / 29;

  it("is the day of the point under it", () => {
    expect(sparklineIndexAtX(4 + step * 10, options)).toBe(10);
  });

  it("is the nearest day, the earlier one short of half way and the later one past it", () => {
    expect(sparklineIndexAtX(4 + step * 10.45, options)).toBe(10);
    expect(sparklineIndexAtX(4 + step * 10.55, options)).toBe(11);
  });

  it("stops at the last day at the right edge of the box", () => {
    expect(sparklineIndexAtX(WIDTH, options)).toBe(29);
  });
});

describe("the change from one series to another", () => {
  const layout = (ys: number[], baselineY = 28): SparklineLayout => ({
    band: 0,
    baselineY,
    domain: [0, 1],
    points: ys.map((y, index) => ({ value: y, x: index, y })),
  });
  const ys = (frame: SparklineLayout) => frame.points.map((point) => point.y);

  it("moves the points and the baseline gradually", () => {
    const frame = interpolateSparklineLayout(
      layout([28, 4, 16], 28),
      layout([8, 24, 16], 22),
      0.5
    );
    expect(ys(frame)).toEqual([18, 14, 16]);
    expect(frame.baselineY).toBe(25);
  });

  it("starts from the old shape stretched over the days of the new period", () => {
    const frame = interpolateSparklineLayout(
      layout([0, 10, 20]),
      layout([28, 28, 28, 28, 28]),
      0
    );
    expect(ys(frame)).toEqual([0, 5, 10, 15, 20]);
  });
});
