// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "../../charts/area-chart";

/** The shade under the line of the sales, as it is painted: its color and how it fades from the line to the floor. */

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 220,
    parentRef: { current: null },
    resize: () => undefined,
    width: 600,
  }),
}));

// finished drawing, with nothing moving
vi.mock("../../../lib/motion-level", () => ({ useMotionLevel: () => "none" }));

const SALES = "var(--chart-sales)";
const CITED = /^url\(#(.+)\)$/;

const mounted: (() => void)[] = [];

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  // happy-dom rejects the animations cancelled on the way out: they finish at once
  MotionGlobalConfig.skipAnimations = true;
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
    await vi.waitFor(check);
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
}

/** The gradient the area under the line is painted with: the one of the id it cites. */
async function shade() {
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
      })
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const area = () =>
    host.querySelector("[data-chart-area] path[fill^='url(#area-gradient-']");
  await settled(() => expect(area()).not.toBeNull());
  const id = CITED.exec(area()?.getAttribute("fill") ?? "")?.[1];
  const gradient = host.querySelector(`linearGradient[id="${id}"]`);
  const stops = [...(gradient?.querySelectorAll("stop") ?? [])].map((stop) => {
    const { style } = stop as SVGStopElement;
    return {
      at: Number.parseFloat(stop.getAttribute("offset") ?? ""),
      color: style.getPropertyValue("stop-color"),
      // a stop with no opacity is opaque in SVG
      opacity: Number(style.getPropertyValue("stop-opacity") || 1),
    };
  });
  return { gradient, stops };
}

/** The opacity painted at a height of the area (0 is its top, 100 its floor), as SVG blends the stops. */
function opacityAt(stops: { at: number; opacity: number }[], height: number) {
  const next = stops.findIndex((stop) => stop.at >= height);
  const above = stops[next - 1];
  const below = stops[next];
  if (!below) {
    return stops.at(-1)?.opacity;
  }
  if (!above) {
    return below.opacity;
  }
  const way = (height - above.at) / (below.at - above.at);
  return above.opacity + (below.opacity - above.opacity) * way;
}

describe("the shade under the sales", () => {
  it("is of the color of the line, from the top to the floor", async () => {
    const { stops } = await shade();

    expect(new Set(stops.map((stop) => stop.color))).toEqual(new Set([SALES]));
  });

  it("is strongest at the top and fades evenly to nothing at the floor", async () => {
    const { stops } = await shade();

    expect(opacityAt(stops, 0)).toBeCloseTo(0.4, 5);
    expect(opacityAt(stops, 50)).toBeCloseTo(0.2, 5);
    expect(opacityAt(stops, 100)).toBeCloseTo(0, 5);
  });

  it("fades downwards, not across", async () => {
    const { gradient } = await shade();

    expect(
      ["x1", "x2", "y1", "y2"].map((name) => gradient?.getAttribute(name))
    ).toEqual(["0%", "0%", "0%", "100%"]);
  });
});
