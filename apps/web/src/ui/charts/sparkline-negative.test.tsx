// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Sparkline, type SparklineProps } from "./sparkline";

/** The small line of a card with values below zero, and the drawing it must keep without any. */

vi.mock("../../lib/motion-level", () => ({
  useMotionLevel: () => "none",
}));

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

const mounted: (() => void)[] = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

function mount(
  props: Pick<SparklineProps, "values"> & Partial<SparklineProps>
) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(createElement(Sparkline, { width: 100, ...props }));
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

const line = (host: HTMLElement) =>
  host.querySelector("path[pathLength]")?.getAttribute("d") ?? "";

/** Every "x,y" of the path, the control points of the curve included. */
const pairs = (d: string) =>
  [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((match) => ({
    x: Number(match[1]),
    y: Number(match[2]),
  }));

/** The height of each value: the start of the path and the end of each curve. */
const heights = (host: HTMLElement) =>
  pairs(line(host))
    .filter((_, index) => index % 3 === 0)
    .map((point) => point.y);

const dot = (host: HTMLElement) =>
  Number(host.querySelector("circle")?.getAttribute("cy"));
/** The strength of the color at the top of the fill under the line. */
const fill = (host: HTMLElement) =>
  Number(host.querySelector("stop")?.getAttribute("stop-opacity"));

// the box is 32 px tall with 4 px of padding: the highest a point goes is 4 and the lowest is 28
const TOP = 4;
const BOTTOM = 28;

/** The height of a value on a scale whose ends are the second and third arguments. */
const heightOf = (value: number, low: number, high: number) =>
  BOTTOM - ((value - low) / (high - low)) * (BOTTOM - TOP);

const LOSS = [-10, -500, -20, -900];
const CROSSING = [50, -100, 200, -40];

describe("a small line with values below zero", () => {
  it.each([
    ["range", "only losses", LOSS, -900, -10],
    ["zero", "only losses", LOSS, -900, 0],
    ["range", "crossing zero", CROSSING, -100, 200],
    ["zero", "crossing zero", CROSSING, -100, 200],
  ] as const)(
    "on the %s scale draws each value at its height (%s)",
    (domain, _name, values, low, high) => {
      const host = mount({ domain, values });
      const drawnAt = heights(host);
      expect(drawnAt).toHaveLength(values.length);
      for (const [index, value] of values.entries()) {
        expect(drawnAt[index]).toBeCloseTo(heightOf(value, low, high), 2);
      }
      for (const point of pairs(line(host))) {
        expect(point.y).toBeGreaterThanOrEqual(TOP);
        expect(point.y).toBeLessThanOrEqual(BOTTOM);
      }
    }
  );

  it.each(["range", "zero"] as const)(
    "on the %s scale keeps the dot on the last value and on the point read",
    (domain) => {
      const low = -900;
      const high = domain === "zero" ? 0 : -10;
      const atRest = mount({ domain, values: LOSS });
      expect(dot(atRest)).toBeCloseTo(heightOf(-900, low, high), 2);
      for (const [readIndex, value] of LOSS.entries()) {
        const host = mount({
          domain,
          onRead: () => undefined,
          readIndex,
          values: LOSS,
        });
        expect(dot(host)).toBeCloseTo(heightOf(value, low, high), 2);
      }
    }
  );

  it.each(["range", "zero"] as const)(
    "on the %s scale has no fill, which would hang above the line",
    (domain) => {
      expect(fill(mount({ domain, values: LOSS }))).toBe(0);
      expect(fill(mount({ domain, values: CROSSING }))).toBe(0);
      // a loss the series came back from: the last value is above zero
      expect(fill(mount({ domain, values: [-50, 20, 80] }))).toBe(0);
    }
  );

  it.each(["range", "zero"] as const)(
    "on the %s scale is straight and empty when the values are all equal",
    (domain) => {
      const host = mount({ domain, values: [-500, -500, -500] });
      expect(new Set(heights(host)).size).toBe(1);
      expect(fill(host)).toBe(0);
    }
  );

  it("draws a value that is not a finite number as zero", () => {
    const values = [-10, Number.NaN, Number.NEGATIVE_INFINITY, -20];
    const host = mount({ values });
    expect(line(host)).toBe(line(mount({ values: [-10, 0, 0, -20] })));
    // the values below zero around it still take the fill away
    expect(fill(host)).toBe(0);
  });
});

describe("a small line with nothing below zero", () => {
  it.each([
    ["range", [10, 40, 20], [28, 4, 20], 0.3],
    ["zero", [10, 40, 20], [22, 4, 16], 0.3],
    ["range", [0, 0, 30], [28, 28, 4], 0.3],
    ["zero", [0, 0, 30], [28, 28, 4], 0.3],
    ["range", [20, 20, 20], [16, 16, 16], 0],
    ["zero", [20, 20, 20], [4, 4, 4], 0],
    ["range", [0, 0, 0], [16, 16, 16], 0],
    ["zero", [0, 0, 0], [16, 16, 16], 0],
  ] as const)(
    "on the %s scale draws %j as before",
    (domain, values, expected, opacity) => {
      const host = mount({ domain, values });
      expect(heights(host)).toEqual(expected);
      expect(fill(host)).toBe(opacity);
    }
  );

  it.each(["range", "zero"] as const)(
    "on the %s scale draws a value that is not a finite number as zero",
    (domain) => {
      const values = [10, Number.NaN, Number.POSITIVE_INFINITY, 40];
      const host = mount({ domain, values });
      expect(line(host)).toBe(line(mount({ domain, values: [10, 0, 0, 40] })));
    }
  );
});
