import { describe, expect, it } from "vitest";
import type { ChartPhase } from "./chart-phase";
import {
  collectBarValueExtents,
  domainsEqual,
  isLoadingChromePhase,
  isLoadingGridChromePhase,
  isReferenceAreaVisiblePhase,
  isYDomainTweenPhase,
  niceYDomain,
  resolveBarValueDomain,
  resolveTimeSeriesYDomain,
  shouldTweenYDomain,
  type YDomain,
} from "./y-domain-utils";

/**
 * The numbers behind the scale of the charts: where the vertical axis starts and ends for a line or an area, for bars,
 * and for stacked bars, the rounding of its ends, when a change of scale is worth animating, which phases of the chart
 * show its loading look, and when two sets of scales are the same. The data are written by hand; nothing here draws a chart.
 */
const rows = (...values: number[]) => values.map((value) => ({ value }));

describe("the vertical domain of a line or an area", () => {
  it("is the cap given, with a tenth more above it", () => {
    expect(resolveTimeSeriesYDomain(rows(5), ["value"], 200)).toEqual([
      0,
      200 * 1.1,
    ]);
  });

  it("ignores a cap of zero", () => {
    expect(resolveTimeSeriesYDomain(rows(50), ["value"], 0)).toEqual([
      0,
      50 * 1.1,
    ]);
  });

  it("ignores a negative cap", () => {
    expect(resolveTimeSeriesYDomain(rows(50), ["value"], -5)).toEqual([
      0,
      50 * 1.1,
    ]);
  });

  it("is zero to 100 when every value is zero", () => {
    expect(resolveTimeSeriesYDomain(rows(0, 0), ["value"], undefined)).toEqual([
      0,
      100,
    ]);
  });

  it("pads a tenth of the range by half on each side once a value is negative", () => {
    expect(
      resolveTimeSeriesYDomain(rows(-10, 30), ["value"], undefined)
    ).toEqual([-12, 32]);
  });

  it("pads one unit on each side when the negative values are all the same", () => {
    expect(
      resolveTimeSeriesYDomain(rows(-5, -5), ["value"], undefined)
    ).toEqual([-6, -4]);
  });
});

describe("the extents of stacked bars", () => {
  it("run from zero to the total of a stack of positive values", () => {
    expect(collectBarValueExtents([{ a: 3, b: 4 }], ["a", "b"], true)).toEqual({
      maxValue: 7,
      minValue: 0,
    });
  });

  it("run from the total of a stack of negative values up to zero", () => {
    expect(
      collectBarValueExtents([{ a: -3, b: -4 }], ["a", "b"], true)
    ).toEqual({ maxValue: 0, minValue: -7 });
  });
});

describe("the vertical domain of bars", () => {
  it("is zero to a tenth above the highest value", () => {
    expect(resolveBarValueDomain({ maxValue: 50, minValue: 0 })).toEqual([
      0,
      50 * 1.1,
    ]);
  });

  it("is zero to 110 when no value is above zero", () => {
    expect(resolveBarValueDomain({ maxValue: 0, minValue: 0 })).toEqual([
      0,
      100 * 1.1,
    ]);
  });

  it("stretches the padded range to zero when the values are all negative", () => {
    expect(resolveBarValueDomain({ maxValue: -10, minValue: -30 })).toEqual([
      -31, 0,
    ]);
  });

  it("pads a tenth of the range by half on each side when it spans zero", () => {
    expect(resolveBarValueDomain({ maxValue: 30, minValue: -10 })).toEqual([
      -12, 32,
    ]);
  });

  it("pads one unit when the negative values are all the same", () => {
    expect(resolveBarValueDomain({ maxValue: -5, minValue: -5 })).toEqual([
      -6, 0,
    ]);
  });
});

describe("the rounding of the ends of a vertical domain", () => {
  it("rounds the upper end up to a figure that gives even grid lines", () => {
    expect(niceYDomain([0, 103])).toEqual([0, 110]);
  });
});

describe("when a change of vertical domain is worth animating", () => {
  const cases: [string, YDomain, YDomain, boolean][] = [
    ["the same domain away from zero", [10, 110], [10, 110], false],
    ["a lower end that moves a little on a wide span", [0, 100], [0.5, 100], false],
    ["an upper end that moves a little on a wide span", [0, 100], [0, 99.5], false],
    ["a lower end that moves exactly 2% of the span", [0, 100], [2, 100], true],
    ["an upper end that moves exactly 2% of the span", [0, 100], [0, 98], true],
    ["only the lower end moving a lot", [0, 100], [50, 100], true],
    ["only the upper end moving a lot", [0, 100], [0, 50], true],
    ["a new domain a little wider than the old one", [-50, 50], [-50, 52], false],
    ["a new domain a little narrower than the old one", [-50, 52], [-50, 50], false],
  ];

  it.each(cases)("%s", (_name, from, to, tween) => {
    expect(shouldTweenYDomain(from, to)).toBe(tween);
  });
});

describe("the phases of the chart that show the loading look", () => {
  const phases: ChartPhase[] = [
    "loading",
    "exiting",
    "gridTweenReady",
    "revealing",
    "ready",
    "exitingReady",
    "gridTweenLoading",
    "revealingLoading",
  ];
  const names = (test: (phase: ChartPhase) => boolean) =>
    phases.filter((phase) => test(phase));

  it("shimmer and pulse show while loading and while the loading look is revealed", () => {
    expect(names(isLoadingChromePhase)).toEqual(["loading", "revealingLoading"]);
  });

  it("the grid is muted and dashed while loading, exiting and tweening to the loading domain", () => {
    expect(names(isLoadingGridChromePhase)).toEqual([
      "loading",
      "exiting",
      "gridTweenLoading",
    ]);
  });

  it("the vertical domain animates after the series has exited, both ways", () => {
    expect(names(isYDomainTweenPhase)).toEqual([
      "gridTweenReady",
      "gridTweenLoading",
    ]);
  });

  it("the reference bands show once the data is ready or coming in", () => {
    expect(names(isReferenceAreaVisiblePhase)).toEqual([
      "gridTweenReady",
      "revealing",
      "ready",
    ]);
  });
});

describe("whether two sets of vertical domains are the same", () => {
  it("are the same when each axis has the same two ends", () => {
    expect(
      domainsEqual({ left: [0, 110], right: [-5, 5] }, { left: [0, 110], right: [-5, 5] })
    ).toBe(true);
  });

  it("are not the same when one has an axis more", () => {
    expect(domainsEqual({ left: [0, 110] }, { left: [0, 110], right: [0, 1] })).toBe(
      false
    );
  });

  it("are not the same when the lower end differs", () => {
    expect(domainsEqual({ left: [0, 110] }, { left: [1, 110] })).toBe(false);
  });

  it("are not the same when the upper end differs", () => {
    expect(domainsEqual({ left: [0, 110] }, { left: [0, 120] })).toBe(false);
  });

  it("are not the same when the other has another axis in its place", () => {
    expect(domainsEqual({ left: [0, 110] }, { right: [0, 110] })).toBe(false);
  });
});
