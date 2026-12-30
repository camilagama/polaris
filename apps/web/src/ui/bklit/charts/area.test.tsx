// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreaChart, type AreaChartProps } from "../../charts/area-chart";

/**
 * The lines and the area of the chart as a person sees them: the shade under the sales, the dashed costs, and the line
 * that moves while the period is being read.
 */

const motionLevel = vi.hoisted(() => ({ current: "none" }));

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
  useMotionLevel: () => motionLevel.current,
}));

vi.setConfig({ testTimeout: 30_000 });

// happy-dom measures no path, and the blocks only paint a dashed or a pulsing line once they know its length
Object.defineProperty(
  Object.getPrototypeOf(
    document.createElementNS("http://www.w3.org/2000/svg", "path")
  ),
  "getTotalLength",
  { configurable: true, value: () => 500 }
);

const SALES = "var(--chart-sales)";
const COSTS = "var(--chart-3)";
const PULSE = "path[stroke^='url(#line-loading']";

const mounted: (() => void)[] = [];

beforeEach(() => {
  motionLevel.current = "none";
  // happy-dom rejects the animations cancelled on the way out: they finish at once
  MotionGlobalConfig.skipAnimations = true;
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

/** Waits outside `act`, as the blocks set their state on their own timers. */
async function settled(check: () => void, timeout = 5000) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
  try {
    await vi.waitFor(check, { interval: 20, timeout });
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
}

function mount(props: Partial<AreaChartProps>) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(AreaChart, {
        color: SALES,
        data: [
          { label: "17/10", value: 120 },
          { label: "18/10", value: 340 },
          { label: "19/10", value: 90 },
        ],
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
  return host;
}

const paths = (host: HTMLElement, selector: string) => [
  ...host.querySelectorAll(`[data-chart-area] ${selector}`),
];

const WITH_COSTS = {
  secondary: {
    data: [
      { label: "17/10", value: 40 },
      { label: "18/10", value: 60 },
      { label: "19/10", value: 30 },
    ],
    legend: "Custos",
    name: "Custos",
  },
};

describe("the sales of the period", () => {
  it("have the shade under their line", async () => {
    const host = mount({});

    await settled(() => {
      expect(
        paths(host, "path[fill^='url(#area-gradient-drawn-']")
      ).toHaveLength(1);
    });
  });
});

describe("the costs beside the sales", () => {
  it("are a dashed line, with no solid line of their color under it", async () => {
    const host = mount(WITH_COSTS);

    await settled(() => {
      const dashes = paths(host, `path[stroke='${COSTS}']`).map((path) =>
        path.getAttribute("stroke-dasharray")
      );
      expect(dashes).toContain("5,4");
      expect(dashes).not.toContain(null);
    });
    expect(
      paths(host, `path[stroke='${SALES}']`).map((path) =>
        path.getAttribute("stroke-dasharray")
      )
    ).toEqual([null]);
  });
});

describe("a period being read, on a computer", () => {
  it("draws no line of sales, only the one that moves", async () => {
    motionLevel.current = "full";
    // a sweep that ends at once arms the pause timer of the loop, which would outlive the test
    MotionGlobalConfig.skipAnimations = false;
    const host = mount({ data: [], loading: true });

    await settled(() => expect(paths(host, PULSE)).toHaveLength(1));

    const painted = paths(host, "path[stroke]")
      .map((path) => path.getAttribute("stroke") ?? "")
      .filter((stroke) => stroke !== "transparent");
    expect(painted).toEqual([expect.stringMatching(/^url\(#line-loading/)]);
  });

  it("keeps the line moving: it comes back after it has crossed the chart", async () => {
    motionLevel.current = "full";
    MotionGlobalConfig.skipAnimations = false;
    const host = mount({ data: [], loading: true });
    await settled(() => expect(paths(host, PULSE)).toHaveLength(1));
    // the stretch of the line on the screen is the width of the window that clips it
    const shown = () => {
      const id = paths(host, PULSE)[0]
        ?.getAttribute("clip-path")
        ?.slice("url(#".length, -1);
      const window = host.querySelector(`[id="${id}"] rect`);
      return Number.parseFloat(window?.getAttribute("width") ?? "0");
    };

    await settled(() => expect(shown()).toBeGreaterThan(100), 10_000);
    await settled(() => expect(shown()).toBeLessThan(1), 10_000);
    await settled(() => expect(shown()).toBeGreaterThan(100), 10_000);
  });
});
