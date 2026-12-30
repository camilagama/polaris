// @vitest-environment happy-dom
import { frame, MotionConfig } from "motion/react";
import { act, createElement, createRef, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChartBridge, type ChartHandle } from "../../../charts/chart-bridge";
import { Area, AreaChart } from "../area-chart";
import { AreaSparkline } from "../sparkline";
import { ChartTooltip } from "./chart-tooltip";

/**
 * With the reduced motion of the MotionConfig every mark of the day read is at the new point at once; without it the
 * springs carry them there. The plot is 520 px wide, so the three days are at 0, 260 and 520.
 */

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 220,
    parentRef: { current: null },
    resize: () => undefined,
    width: 600,
  }),
}));

vi.setConfig({ testTimeout: 30_000 });

// happy-dom rejects the animations cancelled on the way, and `skipAnimations` would make the springs jump too
vi.spyOn(Animation.prototype, "cancel").mockImplementation(() => undefined);

// happy-dom measures no path, and the blocks only paint a line once they know its length
Object.defineProperty(
  Object.getPrototypeOf(
    document.createElementNS("http://www.w3.org/2000/svg", "path")
  ),
  "getTotalLength",
  { configurable: true, value: () => 500 }
);

const DATA = [120, 340, 90].map((value, index) => ({
  date: new Date(2026, 9, 17 + index),
  value,
}));
const MARGIN = { bottom: 40, left: 40, right: 40, top: 40 };
const AT_LAST_DAY = {
  // the cursor is 1 px wide, centred on the day
  line: 519.5,
  dot: 520,
  halo: 520,
  // the date is placed from the edge of the box, the margin included
  date: 560,
  // the bright stretch of the series starts at the day before
  stretch: 260,
};

const mounted: (() => void)[] = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

/** Waits outside `act`, as the blocks set their state on their own timers. */
async function settled(check: () => void) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
  try {
    await vi.waitFor(check, { timeout: 8000 });
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
}

/** The next frame of motion, painted: a value that jumps is on the element by then, a spring has barely left. */
const painted = () =>
  new Promise<void>((resolve) => {
    frame.postRender(() => resolve());
  });

function mount(element: ReactNode) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (next: ReactNode) => act(() => root.render(next));
  render(element);
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return { host, render };
}

const attribute = (host: HTMLElement, selector: string, name: string) =>
  Number(host.querySelector(selector)?.getAttribute(name) ?? Number.NaN);

function marks(host: HTMLElement) {
  const halo = host.querySelector("circle[fill-opacity='0.3']");
  const date = host.querySelector(".rounded-full.bg-foreground")?.parentElement;
  const bright = host.querySelector("path[clip-path][stroke-linecap='round']");
  const clip = bright?.getAttribute("clip-path")?.slice("url(#".length, -1);
  return {
    line: attribute(host, "rect[fill^='url(#tooltip-indicator']", "x"),
    dot: Number(halo?.nextElementSibling?.getAttribute("cx") ?? Number.NaN),
    halo: Number(halo?.getAttribute("cx") ?? Number.NaN),
    date: Number.parseFloat(date?.style.left ?? ""),
    stretch: Number(
      host
        .querySelector(`[id='${clip}'] rect`)
        ?.getAttribute("x") ?? Number.NaN
    ),
  };
}

/** The chart with the first day already read, and the way to read another one. */
async function chartReading(reducedMotion: "always" | "never") {
  const handle = createRef<ChartHandle | null>() as {
    current: ChartHandle | null;
  };
  const { host } = mount(
    createElement(
      MotionConfig,
      { reducedMotion },
      createElement(AreaChart, {
        animationDuration: 0,
        aspectRatio: "auto",
        children: [
          createElement(Area, {
            animate: false,
            dataKey: "value",
            key: "series",
          }),
          createElement(ChartTooltip, { key: "tooltip" }),
          createElement(ChartBridge, {
            bestIndex: null,
            color: "red",
            handle,
            key: "bridge",
          }),
        ],
        data: DATA,
        margin: MARGIN,
        style: { height: 220 },
      })
    )
  );
  const read = (index: number) => act(() => handle.current?.show(index));
  // asked again until it shows: the bridge takes a day only once the chart has loaded
  await settled(() => {
    handle.current?.show(0);
    expect(marks(host).dot).toBe(0);
  });
  await painted();
  const hide = () => act(() => handle.current?.hide());
  return { hide, host, read };
}

describe("the marks of the day read, with reduced motion", () => {
  it("are at the new day at once: line, dot, halo, date and bright stretch", async () => {
    const { host, read } = await chartReading("always");

    read(2);

    const { stretch: _onTheNextFrame, ...atOnce } = AT_LAST_DAY;
    expect(marks(host)).toMatchObject(atOnce);
    await painted();
    expect(marks(host)).toEqual(AT_LAST_DAY);
  });

  it("show the halo at its full size as it appears", async () => {
    const { hide, host, read } = await chartReading("always");
    hide();

    read(2);

    expect(attribute(host, "circle[fill-opacity='0.3']", "r")).toBe(13);
  });
});

describe("the marks of the day read, with motion", () => {
  it("leave on their springs and arrive later", async () => {
    const { host, read } = await chartReading("never");

    read(2);
    await painted();

    const onTheWay = marks(host);
    for (const [mark, target] of Object.entries(AT_LAST_DAY)) {
      expect(onTheWay[mark as keyof typeof AT_LAST_DAY], mark).toBeLessThan(
        target - 1
      );
    }
    await settled(() => {
      const arrived = marks(host);
      for (const [mark, target] of Object.entries(AT_LAST_DAY)) {
        expect(arrived[mark as keyof typeof AT_LAST_DAY], mark).toBeCloseTo(
          target,
          0
        );
      }
    });
  });
});

/** The left edge of the bright stretch of a miniature, read at the first point and then at the last. */
async function miniatureReading(reducedMotion: "always" | "never") {
  const miniature = (hoverIndex: number) =>
    createElement(
      MotionConfig,
      { reducedMotion },
      createElement(AreaSparkline<{ value: number }>, {
        animate: false,
        data: [{ value: 1 }, { value: 3 }, { value: 2 }],
        dataKey: "value",
        hoverIndex,
        padding: 0,
        width: 200,
      })
    );
  const { host, render } = mount(miniature(0));
  await painted();
  render(miniature(2));
  await painted();
  return () => attribute(host, "clipPath rect", "x");
}

describe("the bright stretch of the miniature", () => {
  it("is at the new point at once with reduced motion", async () => {
    const left = await miniatureReading("always");

    expect(left()).toBe(100);
  });

  it("springs there with motion", async () => {
    const left = await miniatureReading("never");

    expect(left()).toBeLessThan(99);
    await settled(() => expect(left()).toBeCloseTo(100, 0));
  });
});
