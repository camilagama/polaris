// @vitest-environment happy-dom
import { act, createElement, type RefObject } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  resolveDashTailBounds,
  usePathStrokeMetrics,
} from "./path-stroke-utils";

/**
 * What the dashed line of a series depends on: whether there is a stretch to dash, and the shape and length read from
 * the drawn path, again each time the drawing changes. The area chart dashes its second series from the first day.
 */
describe("the stretch of a series drawn dashed", () => {
  it("exists from the first day with two days or more", () => {
    expect(resolveDashTailBounds(0, 7)).toBe(true);
    expect(resolveDashTailBounds(0, 2)).toBe(true);
  });

  it("does not exist without a second day after its start, or without a start", () => {
    expect(resolveDashTailBounds(0, 1)).toBe(false);
    expect(resolveDashTailBounds(6, 7)).toBe(false);
    expect(resolveDashTailBounds(undefined, 7)).toBe(false);
  });
});

const mounted: (() => void)[] = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

/** A drawn path: happy-dom does not measure SVG, so the shape and the length are written by hand. */
function drawnPath(d: string, length: number) {
  const path = { d, length };
  const ref = {
    current: {
      getAttribute: (name: string) => (name === "d" ? path.d : null),
      getTotalLength: () => path.length,
    },
  } as unknown as RefObject<SVGPathElement | null>;
  return { path, ref };
}

function readMetrics(ref: RefObject<SVGPathElement | null>) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const read = {
    current: undefined as ReturnType<typeof usePathStrokeMetrics> | undefined,
  };
  function Probe({ drawing }: { drawing: number }) {
    read.current = usePathStrokeMetrics(ref, [drawing]);
    return null;
  }
  const draw = (drawing: number) =>
    act(() => root.render(createElement(Probe, { drawing })));
  draw(1);
  mounted.push(() => act(() => root.unmount()));
  return { read, draw };
}

describe("the measure of a drawn series", () => {
  it("is the shape and the length of the path", () => {
    const { ref } = drawnPath("M0,0L30,40", 50);
    const { read } = readMetrics(ref);
    expect(read.current).toEqual({ pathD: "M0,0L30,40", pathLength: 50 });
  });

  it("follows the path when the drawing changes", () => {
    const { path, ref } = drawnPath("M0,0L30,40", 50);
    const { read, draw } = readMetrics(ref);
    path.d = "M0,0L60,80";
    path.length = 100;
    draw(2);
    expect(read.current).toEqual({ pathD: "M0,0L60,80", pathLength: 100 });
  });

  it("follows a new shape of the same length", () => {
    const { path, ref } = drawnPath("M0,0L30,40", 50);
    const { read, draw } = readMetrics(ref);
    path.d = "M0,40L30,0";
    draw(2);
    expect(read.current).toEqual({ pathD: "M0,40L30,0", pathLength: 50 });
  });
});
