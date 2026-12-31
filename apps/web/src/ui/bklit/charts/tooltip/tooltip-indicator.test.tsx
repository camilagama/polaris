// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "../../../charts/area-chart";

/**
 * The vertical line through the day read on the chart of the screens: where it runs and how it is painted.
 */

const motion = vi.hoisted(() => ({ level: "none" }));

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 220,
    parentRef: { current: null },
    resize: () => undefined,
    width: 600,
  }),
}));
vi.mock("../../../../lib/motion-level", () => ({
  useMotionLevel: () => motion.level,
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

const DATA = [
  { label: "17/10", value: 120 },
  { label: "18/10", value: 340 },
  { label: "19/10", value: 90 },
];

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
    await vi.waitFor(check, { timeout: 8000 });
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
}

async function chart() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(AreaChart, {
        data: DATA,
        formatValue: String,
        label: "Vendas por dia",
        markers: "all",
      })
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  // the rings of the days are drawn once the blocks finished loading: from then on a day can be read
  await settled(() =>
    expect(host.querySelector("[data-chart-marks]")).not.toBeNull()
  );
  // the effects of that render, and the render they ask for, run on later turns
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  return host;
}

const keyboard = (host: HTMLElement) => {
  const input = host.querySelector<HTMLInputElement>("input[type='range']");
  if (!input) {
    throw new Error("no keyboard control");
  }
  return input;
};
/** The keyboard arrives at the chart, which reads the last day. */
const focus = (host: HTMLElement) => act(() => keyboard(host).focus());
function walk(host: HTMLElement, index: number) {
  const input = keyboard(host);
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  act(() => {
    setter?.call(input, String(index));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const number = (element: Element | null | undefined, name: string) =>
  Number(element?.getAttribute(name) ?? Number.NaN);

const cursor = (host: HTMLElement) =>
  host.querySelector("[data-chart-area] rect[fill^='url(#tooltip-indicator']");

function line(host: HTMLElement) {
  const rect = cursor(host);
  const width = number(rect, "width");
  return {
    day: Math.round(number(rect, "x") + width / 2),
    width,
    top: number(rect, "y"),
    height: number(rect, "height"),
  };
}

/** A line of 1 px on a day, from the top of the plot to its floor (the lowest line of the grid). */
function through(host: HTMLElement, index: number) {
  const ring = host.querySelectorAll("[data-chart-marks] circle")[index];
  const grid = [...host.querySelectorAll("[data-chart-area] .chart-grid line")];
  return {
    day: Math.round(number(ring, "cx")),
    width: 1,
    top: 0,
    height: Math.max(...grid.map((gridLine) => number(gridLine, "y1"))),
  };
}

describe("the line of the day read, on a desktop", () => {
  beforeEach(() => {
    motion.level = "full";
  });

  it("stays inside the plot on the day the arrows walk to", async () => {
    const host = await chart();
    focus(host);
    await settled(() => expect(line(host)).toEqual(through(host, 2)));

    walk(host, 1);

    await settled(() => expect(line(host)).toEqual(through(host, 1)));
  });
});

describe("the line of the day read, on a phone and with reduced motion", () => {
  it("stays inside the plot on the day the arrows walk to", async () => {
    const host = await chart();
    focus(host);

    walk(host, 1);

    expect(line(host)).toEqual(through(host, 1));
  });
});

describe("the paint of the line of the day read", () => {
  it("is the color of the cursor, solid along its middle", async () => {
    const host = await chart();

    focus(host);

    const paint = cursor(host)?.getAttribute("fill")?.slice("url(#".length, -1);
    const stops = [
      ...host.querySelectorAll<SVGStopElement>(`[id='${paint}'] stop`),
    ];
    const middle = stops.find((stop) => stop.getAttribute("offset") === "50%");
    expect(middle?.style.stopColor).toBe("var(--chart-crosshair)");
    expect(Number(middle?.style.stopOpacity)).toBe(1);
  });
});
