// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "../../charts/area-chart";

/**
 * What the chart context hands to the blocks, as a person sees it in the app's area chart: a line that goes through
 * every day, and a tooltip beside the pointed day that stays inside the chart.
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

// finished drawing, with nothing moving: the tooltip is where it goes at once
vi.mock("../../../lib/motion-level", () => ({ useMotionLevel: () => "none" }));

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

// happy-dom measures no path, and the blocks only paint the line once they know its length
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
  { label: "20/10", value: 210 },
];
const PATH_COMMAND = /[MLC][^MLCZ]*/g;
const PLOT_LEFT = /^translate\(([\d.]+),/;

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
    await vi.waitFor(check);
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
}

async function mount() {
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
  await settled(() =>
    expect(host.querySelectorAll("[data-chart-mark]")).toHaveLength(DATA.length)
  );
  return host;
}

/** The rings of the days, in the coordinates of the plot. */
const days = (host: HTMLElement) =>
  [...host.querySelectorAll("[data-chart-mark]")].map((mark) => ({
    x: Number(mark.getAttribute("cx")),
    y: Number(mark.getAttribute("cy")),
  }));

/** The points a path goes through: the end of each of its commands, without the control points of the curves. */
const vertices = (path: string) =>
  (path.match(PATH_COMMAND) ?? []).map((command) => {
    const [x, y] = command.slice(1).split(",").slice(-2).map(Number);
    return { x, y };
  });

const rounded = (
  points: { x?: number | undefined; y?: number | undefined }[]
) => points.map(({ x, y }) => `${x?.toFixed(1)},${y?.toFixed(1)}`);

const plot = (host: HTMLElement) => {
  const group = host.querySelector("[data-chart-area] .chart-grid");
  if (!group?.parentElement) {
    throw new Error("no plot");
  }
  return group.parentElement;
};

/** The pointer over a day of the drawing; the answer is where the day and the tooltip are, from the left of the chart. */
async function pointAt(host: HTMLElement, index: number) {
  const area = plot(host);
  const margin = Number(
    PLOT_LEFT.exec(area.getAttribute("transform") ?? "")?.[1]
  );
  const day = margin + (days(host)[index]?.x ?? Number.NaN);
  // happy-dom has no screen matrix and no border width: the pointer is then read from the box of the drawing, at 0
  Object.defineProperty(area.closest("svg"), "getScreenCTM", {
    value: () => null,
  });
  Object.defineProperty(area, "clientLeft", { value: 0 });
  Object.defineProperty(area, "clientTop", { value: 0 });
  act(() => {
    area.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
    area.dispatchEvent(
      new MouseEvent("mousemove", { bubbles: true, clientX: day })
    );
  });
  const row = () => host.querySelector("[data-chart-tooltip-row]");
  await settled(() =>
    expect(row()?.parentElement?.textContent).toContain(
      String(DATA[index]?.value)
    )
  );
  let box = row()?.parentElement ?? null;
  while (box && !box.style.left) {
    box = box.parentElement;
  }
  return { day, tooltip: Number.parseFloat(box?.style.left ?? "") };
}

describe("the line of the area chart", () => {
  it("goes through every day, from the first to the last", async () => {
    const host = await mount();
    const line = host.querySelector(
      "[data-chart-area] path[stroke='var(--chart-line-primary)']"
    );

    expect(rounded(vertices(line?.getAttribute("d") ?? ""))).toEqual(
      rounded(days(host))
    );
  });
});

describe("the tooltip of the pointed day", () => {
  it("opens to the right of the first day, inside the chart", async () => {
    const host = await mount();

    // with room on the right, a tooltip flipped to the left of the first day leaves the chart
    const { day, tooltip } = await pointAt(host, 0);

    expect(tooltip).toBeGreaterThan(day);
  });
});
