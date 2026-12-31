// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "../../charts/area-chart";

/**
 * The line that runs while the period is read, on a computer: the stretch of it that is lit at each frame of one
 * crossing of the chart, and how much of its height is lit.
 */

// the frames and their clock are the test's, so the crossing is the same whatever the machine is doing. It has to be in
// place before the animation library is imported, which keeps the `requestAnimationFrame` it finds
const clock = vi.hoisted(() => {
  let now = 1000;
  let queued: FrameRequestCallback[] = [];
  globalThis.requestAnimationFrame = (callback) => queued.push(callback);
  performance.now = () => now;
  return {
    async frame() {
      now += 16;
      const due = queued;
      queued = [];
      for (const callback of due) {
        callback(now);
      }
      // the library keeps the time it has read until the next microtask
      await Promise.resolve();
    },
  };
});

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 220,
    parentRef: { current: null },
    resize: () => undefined,
    width: 600,
  }),
}));
vi.mock("../../../lib/motion-level", () => ({
  useMotionLevel: () => "full",
}));

vi.setConfig({ testTimeout: 30_000 });

// happy-dom measures no path, and the blocks only paint a pulsing line once they know its length
Object.defineProperty(
  Object.getPrototypeOf(
    document.createElementNS("http://www.w3.org/2000/svg", "path")
  ),
  "getTotalLength",
  { configurable: true, value: () => 500 }
);

const PULSE = "path[stroke^='url(#line-loading']";
/** The last point of a path: its x is where the line ends. */
const LAST_X = /([\d.]+),[\d.]+$/;
const SHIFT = /translateX\((-?[\d.]+)px\)/;
/** More frames than one crossing takes. */
const FRAMES = 200;

const mounted: (() => void)[] = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

/** The stretch of the line that is lit, from one x to another, and the x where the line ends. */
interface Lit {
  end: number;
  from: number;
  to: number;
}

function litStretch(host: HTMLElement): Lit {
  const line = host.querySelector(PULSE);
  const id = line?.getAttribute("clip-path")?.slice("url(#".length, -1);
  const window = host.querySelector<SVGRectElement>(`[id="${id}"] rect`);
  const end = Number(LAST_X.exec(line?.getAttribute("d") ?? "")?.[1]);
  const left = Number(SHIFT.exec(window?.style.transform ?? "")?.[1] ?? 0);
  const right = left + Number.parseFloat(window?.getAttribute("width") ?? "");
  const onLine = (x: number) => Math.min(Math.max(x, 0), end);
  return { end, from: onLine(left), to: onLine(right) };
}

/** A period being read, from the moment its line is on the screen, before the first frame of the crossing. */
async function periodBeingRead() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(AreaChart, {
        data: [],
        formatValue: String,
        label: "Vendas por dia",
        loading: true,
      })
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
  await vi.waitFor(() => expect(host.querySelector(PULSE)).not.toBeNull());
  // the wait is outside `act`, as the blocks set their state on their own timers; what follows is inside again
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  return host;
}

/** Walks the first crossing, up to the frame where the line has gone dark again. */
async function oneCrossing() {
  const host = await periodBeingRead();
  const stretches: Lit[] = [];
  let crossed = false;
  while (stretches.length < FRAMES) {
    await clock.frame();
    const lit = litStretch(host);
    stretches.push(lit);
    crossed ||= lit.to - lit.from > lit.end / 2;
    // stopping here leaves no pause armed: the crossing has not finished yet
    if (crossed && lit.to - lit.from < 1) {
      break;
    }
  }
  return stretches;
}

/** How far the furthest moving end goes from one frame to the next. */
const longestStep = (stretches: Lit[]) =>
  Math.max(
    ...stretches.slice(1).map((lit, index) => {
      const before = stretches[index] ?? lit;
      return Math.max(
        Math.abs(lit.from - before.from),
        Math.abs(lit.to - before.to)
      );
    })
  );

const ascending = (values: number[]) => [...values].sort((a, b) => a - b);

describe("the line that runs across a period being read", () => {
  it("lights up from its left end until it is lit as a whole, without jumping", async () => {
    const stretches = await oneCrossing();
    const arrived = stretches.findIndex((lit) => lit.to >= lit.end);
    const growing = stretches.slice(0, arrived);

    expect(arrived).toBeGreaterThan(0);
    expect(growing.length).toBeGreaterThan(10);
    expect(growing.filter((lit) => lit.from !== 0)).toEqual([]);
    expect(growing.map((lit) => lit.to)).toEqual(
      ascending(growing.map((lit) => lit.to))
    );
    expect(
      Math.max(...stretches.map((lit) => (lit.to - lit.from) / lit.end))
    ).toBeGreaterThan(0.9);
    // the crossing takes about two seconds: no frame of it moves an end by a fifth of the line
    expect(longestStep(stretches)).toBeLessThan((stretches[0]?.end ?? 0) / 5);
  });

  it("then goes out through its right end until nothing of it is left", async () => {
    const stretches = await oneCrossing();
    const arrived = stretches.findIndex((lit) => lit.to >= lit.end);
    const leaving = stretches.slice(arrived);

    expect(arrived).toBeGreaterThan(0);
    expect(leaving.filter((lit) => lit.to !== lit.end)).toEqual([]);
    expect(leaving.map((lit) => lit.from)).toEqual(
      ascending(leaving.map((lit) => lit.from))
    );
    const last = leaving.at(-1);
    expect((last?.to ?? 0) - (last?.from ?? 0)).toBeLessThan(1);
  });

  it("is lit from its highest point to its lowest", async () => {
    const host = await periodBeingRead();
    const line = host.querySelector(PULSE);
    const id = line?.getAttribute("clip-path")?.slice("url(#".length, -1);
    const window = host.querySelector(`[id="${id}"] rect`);
    const top = Number(window?.getAttribute("y"));
    const bottom = top + Number(window?.getAttribute("height"));
    // every y of the path, the control points of its curves included: the curve stays between them. The path is
    // only `M` and `C` pairs, so the y values are every other number
    const heights = (line?.getAttribute("d")?.match(/-?[\d.]+/g) ?? [])
      .filter((_, index) => index % 2 === 1)
      .map(Number);

    expect(heights.length).toBeGreaterThan(1);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(top);
    expect(Math.max(...heights)).toBeLessThanOrEqual(bottom);
  });
});
