// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreaChart, type AreaChartProps } from "./area-chart";
import { MARGIN } from "./chart-data";

/**
 * The dates under the area chart, the rings of its days and the mark of the day read with the keyboard, as a person
 * sees them.
 */

const box = vi.hoisted(() => ({ level: "none", width: 600 }));

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 220,
    parentRef: { current: null },
    resize: () => undefined,
    width: box.width,
  }),
}));
vi.mock("../../lib/motion-level", () => ({
  useMotionLevel: () => box.level,
}));

// longer than the wait of `settled`, so a failed wait says what it waited for
vi.setConfig({ testTimeout: 20_000 });

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

const mounted: (() => void)[] = [];

beforeEach(() => {
  box.level = "none";
  box.width = 600;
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

const days = (values: readonly number[]) =>
  values.map((value, index) => ({
    label: `${String(index + 1).padStart(2, "0")}/10`,
    value,
  }));

function draw(
  values: readonly number[],
  markers?: AreaChartProps["markers"]
): HTMLElement {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(AreaChart, {
        data: days(values),
        formatValue: String,
        label: "Vendas por dia",
        ...(markers ? { markers } : {}),
      })
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

/** The rings are drawn once the blocks finished loading. */
const loaded = async (host: HTMLElement) => {
  await settled(() =>
    expect(host.querySelector("[data-chart-marks]")).not.toBeNull()
  );
  // the effects of that render, and the render they ask for, run on later turns
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
};

async function mount(
  values: readonly number[],
  markers?: AreaChartProps["markers"]
) {
  const host = draw(values, markers);
  await loaded(host);
  return host;
}

const AXIS_DATE = "[data-chart-area] span.whitespace-nowrap.text-chart-label";
const month = days(Array.from({ length: 30 }, () => 100)).map(
  (day) => day.value
);
/** The plot is the box less the margins of the sides (the labels of the y axis fit in the left one here). */
const sides = MARGIN.left + Number(MARGIN.right);

describe("the dates under the drawing", () => {
  it.each([
    ["a narrow card", 150, ["01/10", "16/10", "30/10"]],
    ["a card with room for four", 270, ["01/10", "11/10", "21/10", "30/10"]],
    ["a wide chart", 1000, ["01/10", "08/10", "16/10", "23/10", "30/10"]],
  ])("are as many as %s has room for", async (_, plot, dates) => {
    box.width = plot + sides;
    const host = await mount(month);
    expect(
      [...host.querySelectorAll(AXIS_DATE)].map((date) => date.textContent)
    ).toEqual(dates);
  });
});

/** A week whose best day is the fifth, with no sale on the third and on the last one (today). */
const WEEK = [120, 340, 0, 90, 510, 60, 0];

/** The rings on the screen: which day of the week each one is on, and how it looks. */
function rings(host: HTMLElement) {
  const step = (box.width - sides) / (WEEK.length - 1);
  return [...host.querySelectorAll("[data-chart-marks] circle")].map(
    (ring) => ({
      day: Math.round(Number(ring.getAttribute("cx")) / step),
      fill: ring.getAttribute("fill"),
      radius: Number(ring.getAttribute("r")),
      stroke: ring.getAttribute("stroke"),
    })
  );
}

const INK = "var(--chart-5)";
// a sold day is filled with the color of the series (the card color around it comes from the class)
const full = (day: number, radius = 3.5) => ({
  day,
  fill: INK,
  radius,
  stroke: null,
});
const hollow = (day: number) => ({
  day,
  fill: "var(--card)",
  radius: 3.5,
  stroke: INK,
});
const BEST = full(4, 5.5);

describe("the rings of the days", () => {
  it("marks every day of a week: full on a day that sold, hollow on a day with none, the best one larger", async () => {
    const host = await mount(WEEK, "all");
    expect(rings(host)).toEqual([
      full(0),
      full(1),
      hollow(2),
      full(3),
      BEST,
      full(5),
      hollow(6),
    ]);
  });

  it("marks only the best day and today in a longer period", async () => {
    const host = await mount(WEEK, "key");
    expect(rings(host)).toEqual([BEST, hollow(6)]);
  });

  it("marks only the best day when the screen asks for no more", async () => {
    const host = await mount(WEEK);
    expect(rings(host)).toEqual([BEST]);
  });
});

const range = (host: HTMLElement) => {
  const input = host.querySelector<HTMLInputElement>("input[type='range']");
  if (!input) {
    throw new Error("no keyboard control");
  }
  return input;
};
const focus = (host: HTMLElement) => act(() => range(host).focus());
const blur = (host: HTMLElement) => act(() => range(host).blur());
function walk(host: HTMLElement, index: number) {
  const input = range(host);
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  act(() => {
    setter?.call(input, String(index));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** The text of the tooltip, empty when there is none on the screen. */
const tooltip = (host: HTMLElement) =>
  host.querySelector("[data-chart-tooltip-row]")?.parentElement?.textContent ??
  "";

describe("the day asked with the keyboard while the chart is still being drawn", () => {
  // at the full level the drawing is revealed over time: the chart is not loaded when the focus arrives
  beforeEach(() => {
    box.level = "full";
  });

  it("shows up only once the chart can show it", async () => {
    const host = draw(WEEK);
    focus(host);
    expect(tooltip(host)).toBe("");
    await settled(() => expect(tooltip(host)).toContain("Vendas"));
  });

  it("does not show up when the keyboard left before the drawing ended", async () => {
    const host = draw(WEEK);
    focus(host);
    blur(host);
    await loaded(host);
    expect(tooltip(host)).toBe("");
  });
});

/** The vertical line and the dot on the series that mark the day read, null when the drawing has none. */
const dayLine = (host: HTMLElement) =>
  host.querySelector("rect[fill^='url(#tooltip-indicator']");
const dayDot = (host: HTMLElement) =>
  [...host.querySelectorAll("[data-chart-area] circle")].find(
    (circle) => !circle.closest("[data-chart-marks]")
  ) ?? null;

/** Where the drawing marks the day read. */
function marked(host: HTMLElement) {
  const line = dayLine(host);
  const dot = dayDot(host);
  return {
    dot: [Number(dot?.getAttribute("cx")), Number(dot?.getAttribute("cy"))],
    line:
      Number(line?.getAttribute("x")) + Number(line?.getAttribute("width")) / 2,
  };
}

/** Where the ring of a day is, on a chart that rings every day. */
function place(host: HTMLElement, day: number) {
  const ring = host.querySelectorAll("[data-chart-marks] circle")[day];
  const x = Number(ring?.getAttribute("cx"));
  return { dot: [x, Number(ring?.getAttribute("cy"))], line: x };
}

describe("the mark of the day read with the keyboard", () => {
  it("is on the day the arrows are on, at the height of its value", async () => {
    const host = await mount(WEEK, "all");
    focus(host);
    walk(host, 1);
    await settled(() => expect(marked(host)).toEqual(place(host, 1)));
    walk(host, 4);
    await settled(() => expect(marked(host)).toEqual(place(host, 4)));
  });

  it("leaves the drawing with the keyboard", async () => {
    const host = await mount(WEEK);
    focus(host);
    await settled(() => expect(tooltip(host)).toContain("Vendas"));
    expect(dayLine(host)).not.toBeNull();
    expect(dayDot(host)).not.toBeNull();
    blur(host);
    await settled(() => {
      expect(tooltip(host)).toBe("");
      expect(dayLine(host)).toBeNull();
      expect(dayDot(host)).toBeNull();
    });
  });
});
