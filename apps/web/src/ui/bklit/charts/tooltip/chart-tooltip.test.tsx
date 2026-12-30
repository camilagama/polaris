// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AreaChart, type AreaChartProps } from "../../../charts/area-chart";

/**
 * What marks the day read on the chart: the date at the bottom, the cursor line, the dot of each series and the box.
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
vi.mock("../../../../lib/motion-level", () => ({
  useMotionLevel: () => "none",
}));

vi.setConfig({ testTimeout: 20_000 });

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

// happy-dom measures no path, and the blocks only paint a dashed line once they know its length
Object.defineProperty(
  Object.getPrototypeOf(
    document.createElementNS("http://www.w3.org/2000/svg", "path")
  ),
  "getTotalLength",
  { configurable: true, value: () => 500 }
);

const SALES = "var(--chart-sales)";
const COSTS = "var(--chart-3)";
const DATA = [
  { label: "17/10", value: 120 },
  { label: "18/10", value: 340 },
  { label: "19/10", value: 90 },
];
/** The longest period the screens draw day by day. */
const TWO_MONTHS = Array.from({ length: 62 }, (_, index) => ({
  label: `dia ${index + 1}`,
  value: 100 + index,
}));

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

async function mount(props: Partial<AreaChartProps> = {}) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(AreaChart, {
        color: SALES,
        data: DATA,
        formatValue: String,
        label: "Vendas por dia",
        ...props,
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
  return host;
}

const range = (host: HTMLElement) => {
  const input = host.querySelector<HTMLInputElement>("input[type='range']");
  if (!input) {
    throw new Error("no keyboard control");
  }
  return input;
};
/** The keyboard reaches the chart (on the last day) and then walks to `index`. */
function read(host: HTMLElement, index: number) {
  const input = range(host);
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  act(() => input.focus());
  act(() => {
    setter?.call(input, String(index));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const TRANSLATE = /translate\((-?[\d.]+)(?:,\s*(-?[\d.]+))?\)/;
/** Where a point of an element of the drawing is in the box of the chart: its own `x` and `y` plus every move above it. */
function onChart(element: Element, x: number, y: number) {
  let left = x;
  let top = y;
  for (
    let node: Element | null = element;
    node && node.tagName.toLowerCase() !== "svg";
    node = node.parentElement
  ) {
    const move = TRANSLATE.exec(node.getAttribute("transform") ?? "");
    left += Number(move?.[1] ?? 0);
    top += Number(move?.[2] ?? 0);
  }
  return { left: Math.round(left), top: Math.round(top) };
}
const number = (element: Element, name: string) =>
  Number(element.getAttribute(name));

/** The dots that mark the day read, one for each series: not the halos around them, not the rings of the days. */
const dots = (host: HTMLElement) =>
  [...host.querySelectorAll("[data-chart-area] circle[r='5']")]
    .filter((circle) => !circle.closest("[data-chart-marks]"))
    .map((circle) => ({
      color: circle.getAttribute("fill"),
      ...onChart(circle, number(circle, "cx"), number(circle, "cy")),
    }));

const PATH_COMMAND = /[MLC][^MLCZ]*/g;
/** The point of the day `index` on the line of the color `stroke`. */
function onLine(host: HTMLElement, stroke: string, index: number) {
  const line = host.querySelector(
    `[data-chart-area] path[stroke='${stroke}']:not([clip-path])`
  );
  const command = line?.getAttribute("d")?.match(PATH_COMMAND)?.[index];
  const [x, y] = command?.slice(1).split(",").slice(-2).map(Number) ?? [];
  if (!line || x === undefined || y === undefined) {
    throw new Error(`no day ${index} on the line ${stroke}`);
  }
  return onChart(line, x, y);
}

/** The date written at the bottom of the chart and where its middle is, or null when there is none. */
function datePill(host: HTMLElement) {
  const items = [...host.querySelectorAll<HTMLElement>("[data-ticker-item]")];
  const first = items[0];
  if (!first) {
    return null;
  }
  // the pill holds every date in a column and shows the one the column is moved to, one line of 24 px each
  const moved = /translateY\((-?[\d.]+)px\)/.exec(
    first.parentElement?.style.transform ?? ""
  );
  const shown = items[Math.round(-Number(moved?.[1] ?? 0) / 24)];
  let box: HTMLElement | null = first;
  while (box && box.style.bottom !== "4px") {
    box = box.parentElement;
  }
  return {
    date: shown?.textContent,
    left: Math.round(Number.parseFloat(box?.style.left ?? "")),
  };
}

describe("the date at the bottom of the chart", () => {
  it("is the one of the day read, under its point, and follows the arrows", async () => {
    const host = await mount();

    read(host, 1);
    await settled(() =>
      expect(datePill(host)).toEqual({
        date: "18/10",
        left: onLine(host, SALES, 1).left,
      })
    );
    read(host, 0);
    await settled(() =>
      expect(datePill(host)).toEqual({
        date: "17/10",
        left: onLine(host, SALES, 0).left,
      })
    );
  });

  it("follows the arrows in a period of two months read day by day", async () => {
    const host = await mount({ data: TWO_MONTHS });

    read(host, 30);
    await settled(() =>
      expect(datePill(host)).toEqual({
        date: "dia 31",
        left: onLine(host, SALES, 30).left,
      })
    );
    read(host, 0);
    await settled(() =>
      expect(datePill(host)).toEqual({
        date: "dia 1",
        left: onLine(host, SALES, 0).left,
      })
    );
  });
});

describe("the cursor line", () => {
  it("crosses the whole height of the plot through the day read", async () => {
    const host = await mount();
    const grid = [...host.querySelectorAll("[data-chart-area] .chart-grid line")];
    const floor = Math.max(...grid.map((line) => number(line, "y1")));

    read(host, 1);

    await settled(() => {
      const cursor = host.querySelector(
        "[data-chart-area] rect[fill^='url(#tooltip-indicator']"
      );
      if (!cursor) {
        throw new Error("no cursor line");
      }
      expect(
        onChart(
          cursor,
          number(cursor, "x") + number(cursor, "width") / 2,
          0
        ).left
      ).toBe(onLine(host, SALES, 1).left);
      expect(number(cursor, "height")).toBe(floor);
    });
  });
});

describe("the dots of the day read", () => {
  it("are one on each line, in its color", async () => {
    const host = await mount({
      secondary: {
        data: [
          { label: "17/10", value: 10 },
          { label: "18/10", value: 20 },
          { label: "19/10", value: 30 },
        ],
        legend: "Custos",
        name: "Custos",
      },
    });

    read(host, 1);

    await settled(() =>
      expect(dots(host)).toEqual([
        // the dot of the sales takes the color of the line the block draws them with
        { color: SALES, ...onLine(host, SALES, 1) },
        { color: COSTS, ...onLine(host, COSTS, 1) },
      ])
    );
  });
});

describe("the box of the day read", () => {
  /** The box that floats over the drawing (the date at the bottom is as wide as its text). */
  const box = (host: HTMLElement) =>
    host.querySelector("[data-chart-area] .z-50:not(.w-max)");

  it("is not left empty over the chart when the day is read above it", async () => {
    const shown = await mount();
    const hidden = await mount({ readingAtRest: false });

    read(shown, 1);
    await settled(() =>
      expect(box(shown)?.classList.contains("hidden")).toBe(false)
    );
    read(hidden, 1);

    await settled(() => expect(dots(hidden)).toHaveLength(1));
    expect(box(hidden)?.classList.contains("hidden") ?? true).toBe(true);
  });
});
