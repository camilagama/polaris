// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AreaChart, type AreaChartProps } from "../../charts/area-chart";
import { MARGIN } from "../../charts/chart-data";

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 220,
    parentRef: { current: null },
    resize: () => undefined,
    width: 600,
  }),
}));
vi.mock("../../../lib/motion-level", () => ({ useMotionLevel: () => "none" }));

vi.setConfig({ testTimeout: 20_000 });

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

const PLOT_WIDTH = 600 - MARGIN.left - MARGIN.right;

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
    await vi.waitFor(check, { timeout: 5000 });
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
}

async function mount(yLines: NonNullable<AreaChartProps["yLines"]>) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(AreaChart, {
        data: [
          { label: "10/10", value: 20 },
          { label: "11/10", value: 90 },
        ],
        formatValue: String,
        label: "Vendas por dia",
        yLines,
      })
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await settled(() => expect(yLabels(host).length).toBeGreaterThan(0));
  return host;
}

// the dates under the drawing share the label class, but never wrap
const yLabels = (host: HTMLElement) => [
  ...host.querySelectorAll<HTMLSpanElement>(
    "[data-chart-area] span.text-chart-label:not(.whitespace-nowrap)"
  ),
];

const lines = (host: HTMLElement) =>
  [...host.querySelectorAll("[data-chart-area] .chart-grid line")].map(
    (line) => ({
      x1: Number(line.getAttribute("x1")),
      x2: Number(line.getAttribute("x2")),
      y1: Number(line.getAttribute("y1")),
      y2: Number(line.getAttribute("y2")),
    })
  );

/** Heights to a hundredth of a pixel, from the top: the label and its line add the margin in a different order. */
const heights = (numbers: number[]) =>
  numbers.map((height) => height.toFixed(2)).sort();

describe.each([3, 4])("the background lines of a chart of %i lines", (asked) => {
  it("run flat from one side of the drawing to the other", async () => {
    const host = await mount(asked);
    const drawn = lines(host);
    expect(drawn.length).toBeGreaterThan(0);
    for (const line of drawn) {
      expect(line).toEqual({
        x1: 0,
        x2: PLOT_WIDTH,
        y1: line.y1,
        y2: line.y1,
      });
    }
  });

  it("are one at the height of each value written, the zero included", async () => {
    const host = await mount(asked);
    const beside = yLabels(host).map(
      (value) =>
        Number.parseFloat(value.parentElement?.style.top ?? "") - MARGIN.top
    );
    expect(heights(lines(host).map((line) => line.y1))).toEqual(
      heights(beside)
    );
  });

  it("fade out at the sides, and none of them is cut off by the fade", async () => {
    const host = await mount(asked);
    const floor = Math.max(...lines(host).map((line) => line.y1));
    const id = host
      .querySelector("[data-chart-area] .chart-grid [mask]")
      ?.getAttribute("mask")
      ?.slice("url(#".length, -1);
    // the mask is what fades: a smaller one than the lines leaves part of them unpainted
    const fadeMask = host.querySelector(`[id="${id}"] rect`);
    expect({
      height: Number(fadeMask?.getAttribute("height")),
      width: Number(fadeMask?.getAttribute("width")),
    }).toEqual({ height: floor, width: PLOT_WIDTH });
    const paint = fadeMask?.getAttribute("fill")?.slice("url(#".length, -1);
    // clear at the two ends and solid between them, or the mask hides what it should only soften
    expect(
      [...host.querySelectorAll<SVGStopElement>(`[id="${paint}"] stop`)].map(
        (stop) => Number(stop.style.stopOpacity)
      )
    ).toEqual([0, 1, 1, 0]);
  });
});
