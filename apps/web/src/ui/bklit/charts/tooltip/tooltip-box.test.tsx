// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipBox, type TooltipBoxProps } from "./tooltip-box";

/**
 * Where the box of a chart's tooltip lands: beside the point read, inside the chart, and following the point as it
 * changes. The chart is 500 x 200 and the box measures 200 x 60; happy-dom lays nothing out, so the size is given.
 */

vi.setConfig({ testTimeout: 30_000 });

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

const BOX = { height: 60, width: 200 };

const mounted: (() => void)[] = [];

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(
    BOX.width
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(
    BOX.height
  );
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  vi.restoreAllMocks();
});

type Props = Partial<Omit<TooltipBoxProps, "children" | "containerRef">> & {
  x: number;
  y: number;
};

function mount(first: Props) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const chart = document.createElement("div");
  const host = document.createElement("div");
  document.body.append(chart, host);
  const root = createRoot(host);
  const containerRef = { current: chart };
  const render = (props: Props) =>
    act(() => {
      root.render(
        createElement(TooltipBox, {
          children: "R$ 90",
          containerHeight: 200,
          containerRef,
          containerWidth: 500,
          visible: true,
          ...props,
        })
      );
    });
  render(first);
  mounted.push(() => {
    act(() => root.unmount());
    chart.remove();
    host.remove();
  });
  return { chart, render };
}

const position = (chart: HTMLElement) => {
  const panel = chart.firstElementChild as HTMLElement | null;
  return {
    left: Number.parseFloat(panel?.style.left ?? ""),
    top: Number.parseFloat(panel?.style.top ?? ""),
  };
};

/** Waits outside `act`: a box that moves on a spring is painted on the next frames. */
async function lands(
  chart: HTMLElement,
  where: { left: number; top: number }
) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
  try {
    // a spring takes over a second to come to rest
    await vi.waitFor(() => expect(position(chart)).toEqual(where), {
      timeout: 8000,
    });
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
}

describe.each([
  ["moving on a spring (wide screen)", {}],
  ["jumping to its place (the area chart on a phone)", { animate: false }],
  [
    "drawn with no entrance (the map on a phone)",
    { animate: false, entrance: false, exit: false },
  ],
])("a tooltip box %s", (_, how) => {
  it("opens to the right of the point, centered on it, with a gap", async () => {
    const { chart } = mount({ ...how, offset: 12, x: 100, y: 100 });
    await lands(chart, { left: 112, top: 70 });
  });

  it("opens to the left of the point, with the same gap, when the right has no room", async () => {
    const { chart } = mount({ ...how, offset: 12, x: 400, y: 100 });
    await lands(chart, { left: 188, top: 70 });
  });

  it("stays inside the chart for a point near the top or the bottom", async () => {
    const { chart, render } = mount({ ...how, offset: 12, x: 100, y: 5 });
    await lands(chart, { left: 112, top: 12 });
    render({ ...how, offset: 12, x: 100, y: 195 });
    await lands(chart, { left: 112, top: 128 });
  });

  it("follows the point as another one is read", async () => {
    const { chart, render } = mount({ ...how, offset: 12, x: 100, y: 60 });
    await lands(chart, { left: 112, top: 30 });
    render({ ...how, offset: 12, x: 250, y: 60 });
    await lands(chart, { left: 262, top: 30 });
    render({ ...how, offset: 12, x: 250, y: 140 });
    await lands(chart, { left: 262, top: 110 });
  });
});

describe("a tooltip box with no gap asked for", () => {
  it("still keeps clear of the point it describes", async () => {
    const { chart } = mount({ x: 100, y: 100 });
    await lands(chart, { left: 116, top: 70 });
  });
});

describe("a tooltip box whose chart pins its height (the area chart on a wide screen)", () => {
  it("stays at that height and still follows the point sideways", async () => {
    const { chart, render } = mount({ top: 40, x: 100, y: 100 });
    await lands(chart, { left: 116, top: 40 });
    render({ top: 40, x: 250, y: 160 });
    await lands(chart, { left: 266, top: 40 });
  });
});

describe("a tooltip box its chart hides", () => {
  // the area chart hides it so that no empty panel covers a reading written over the plot
  it("carries the class that hides it", () => {
    const { chart } = mount({ className: "hidden", x: 100, y: 100 });
    expect(chart.firstElementChild?.classList.contains("hidden")).toBe(true);
  });
});
