// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "./area-chart";
import { MARGIN } from "./chart-data";

/**
 * Where the days of unknown cost and the known ones sit on the drawing: the hatch of each unknown day, the point of a
 * known day alone and the points of the day read, on a plot of a known size.
 */

const WIDTH = 600;
const HEIGHT = 220;
/** The height of the plot: where a value of zero is drawn. */
const FLOOR = HEIGHT - MARGIN.top - MARGIN.bottom;

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: HEIGHT,
    parentRef: { current: null },
    resize: () => undefined,
    width: WIDTH,
  }),
}));

const motion = vi.hoisted(() => ({ level: "none" }));
vi.mock("../../lib/motion-level", () => ({
  useMotionLevel: () => motion.level,
}));

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

const mounted: (() => void)[] = [];

beforeEach(() => {
  motion.level = "none";
});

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

/** Sales of 100 every day, against the costs given (`null`: unknown). */
function draw(costs: readonly (number | null)[]) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const labels = costs.map((_, index) => `${10 + index}/10`);
  act(() => {
    root.render(
      createElement(AreaChart, {
        data: labels.map((label) => ({ label, value: 100 })),
        formatValue: String,
        label: "Vendas por dia",
        secondary: {
          color: "var(--chart-context)",
          data: labels.map((label, index) => ({
            label,
            value: costs[index] as number | null,
          })),
          legend: "Custos",
          name: "Custos",
        },
      })
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

async function mount(costs: readonly (number | null)[]) {
  const host = draw(costs);
  await settled(() =>
    expect(host.querySelector("[data-chart-marks]")).not.toBeNull()
  );
  return host;
}

const PLOT_LEFT = /^translate\(([\d.]+),/;
/** The width of the plot: the box less the room of the y axis and the right margin. */
function plotWidth(host: HTMLElement) {
  const transform = host
    .querySelector("[data-chart-area] .chart-grid")
    ?.parentElement?.getAttribute("transform");
  return (
    WIDTH - Number(PLOT_LEFT.exec(transform ?? "")?.[1]) - Number(MARGIN.right)
  );
}

const hatches = (host: HTMLElement) =>
  [...host.querySelectorAll("[data-chart-unknown-day]")].map((rect) => ({
    day: Number(rect.getAttribute("data-chart-unknown-day")),
    height: Number(rect.getAttribute("height")),
    width: Number(rect.getAttribute("width")),
    x: Number(rect.getAttribute("x")),
  }));

const band = (day: number, x: number, width: number) => ({
  day,
  height: FLOOR,
  width: expect.closeTo(width),
  x: expect.closeTo(x),
});

describe("the hatch of the unknown days", () => {
  it("covers one day of the whole plot each, cut at the two edges, and leaves a day of zero cost clear", async () => {
    const host = await mount([null, 60, null, 0, null]);
    const width = plotWidth(host);
    const day = width / 4;

    expect(hatches(host)).toEqual([
      band(0, 0, day / 2),
      band(2, day * 1.5, day),
      band(4, width - day / 2, day / 2),
    ]);
  });

  it("covers the whole plot when the period has one day", async () => {
    const host = await mount([null]);

    expect(hatches(host)).toEqual([band(0, 0, plotWidth(host))]);
  });

  it("waits for the drawing to be revealed on a desktop", async () => {
    motion.level = "full";
    const host = draw([60, null, 60]);

    expect(host.querySelector("[data-chart-area] .chart-grid")).not.toBeNull();
    expect(hatches(host)).toEqual([]);
    await settled(() => expect(hatches(host)).toHaveLength(1));
  });
});

describe("a known day alone between unknown ones", () => {
  it("has its point on its own day, at the height of its cost", async () => {
    const host = await mount([null, 0, null, 100, null]);
    const day = plotWidth(host) / 4;
    const points = [...host.querySelectorAll("[data-chart-lone-day]")].map(
      (point) => ({
        x: Number(point.getAttribute("cx")),
        y: Number(point.getAttribute("cy")),
      })
    );

    expect(points.map((point) => point.x)).toEqual([
      expect.closeTo(day),
      expect.closeTo(day * 3),
    ]);
    // no cost sits on the floor of the plot, a cost as high as the sales far above it
    expect(points[0]?.y).toBeCloseTo(FLOOR);
    expect(points[1]?.y).toBeLessThan(FLOOR / 2);
  });
});

describe("the day read with the keyboard", () => {
  it("marks the sales and the cost of that day, each at its own height", async () => {
    const host = await mount([50, 50, null]);
    const input = host.querySelector<HTMLInputElement>("input[type='range']");
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    act(() => input?.focus());
    act(() => {
      setter?.call(input, "1");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const marked = (color: string) =>
      host.querySelector(
        `[data-chart-gaps] circle[fill='${color}']:not([data-chart-lone-day])`
      );
    await settled(() => expect(marked("var(--chart-5)")).not.toBeNull());
    const sales = marked("var(--chart-5)");
    const cost = marked("var(--chart-context)");
    const middle = plotWidth(host) / 2;
    expect(Number(sales?.getAttribute("cx"))).toBeCloseTo(middle);
    expect(Number(cost?.getAttribute("cx"))).toBeCloseTo(middle);
    // half the value of the sales, half the height above the floor
    expect(FLOOR - Number(cost?.getAttribute("cy"))).toBeCloseTo(
      (FLOOR - Number(sales?.getAttribute("cy"))) / 2
    );
    expect(Number(sales?.getAttribute("cy"))).toBeLessThan(FLOOR / 2);
  });
});
