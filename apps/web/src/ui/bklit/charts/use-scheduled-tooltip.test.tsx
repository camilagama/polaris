// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "../../charts/area-chart";

/**
 * The tooltip of the area chart changes once per painted frame: what a person reads when the finger moves faster than
 * the screen paints, lifts before it does, or comes back to the same day.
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

// finished drawing: no reveal and no tween of the scales
vi.mock("../../../lib/motion-level", () => ({ useMotionLevel: () => "none" }));

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

const DATA = [
  { label: "17/10", value: 120 },
  { label: "18/10", value: 340 },
  { label: "19/10", value: 90 },
  { label: "20/10", value: 200 },
  { label: "21/10", value: 60 },
];
/** Where each day sits in the plot: 520 px between the first and the last one. */
const DAY_X = [0, 130, 260, 390, 520] as const;
const TRANSLATE_X = /translate\((\d+)/;
const SPACES = /\s+/g;

const mounted: (() => void)[] = [];
const frames = new Map<number, FrameRequestCallback>();

beforeEach(() => {
  // happy-dom has no layout: the pointer position is its clientX, as if the drawing started at the left of the page
  vi.spyOn(SVGGraphicsElement.prototype, "getScreenCTM").mockReturnValue(
    null as never
  );
  for (const side of ["clientLeft", "clientTop"]) {
    Object.defineProperty(SVGElement.prototype, side, {
      configurable: true,
      get: () => 0,
    });
  }
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  frames.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(SVGElement.prototype, "clientLeft");
  Reflect.deleteProperty(SVGElement.prototype, "clientTop");
});

/** Waits outside `act`, as the blocks set their state on their own timers. */
async function settled(check: () => void) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
  try {
    // the springs of the dot and of the lit stretch take more than half of the default second
    await vi.waitFor(check, { timeout: 3000 });
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
}

/** From here on a frame runs only when the test says the screen painted. */
function holdFrames() {
  let last = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    last += 1;
    frames.set(last, callback);
    return last;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
}

function paint() {
  act(() => {
    const due = [...frames.values()];
    frames.clear();
    for (const callback of due) {
      callback(0);
    }
  });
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
        formatValue: (value: number) => `R$ ${value}`,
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
    expect(host.querySelector("[data-chart-marks]")).not.toBeNull()
  );
  holdFrames();

  /** A finger on the drawing at a position of the plot, or lifted when there is none. The screen has not painted yet. */
  const finger = (
    type: "touchend" | "touchmove" | "touchstart",
    x?: number
  ) => {
    const group = host.querySelector("[data-chart-area] svg g[transform]");
    const left = Number(
      TRANSLATE_X.exec(group?.getAttribute("transform") ?? "")?.[1]
    );
    const target = group?.querySelector("rect");
    if (!target) {
      throw new Error("no drawing");
    }
    act(() => {
      target.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches:
            x === undefined
              ? []
              : [{ clientX: left + x, clientY: 50 } as Touch],
        })
      );
    });
  };
  const tooltip = () =>
    (
      host.querySelector("[data-chart-tooltip-row]")?.parentElement
        ?.textContent ?? ""
    )
      .replaceAll(SPACES, " ")
      .trim();
  /** The tooltip fades out: it is gone once its lines left the page. */
  const expectNoTooltip = () => settled(() => expect(tooltip()).toBe(""));

  return { expectNoTooltip, finger, tooltip };
}

describe("the tooltip under a finger", () => {
  it("shows each day the finger passes over", async () => {
    const chart = await mount();
    chart.finger("touchstart", DAY_X[0]);
    paint();
    expect(chart.tooltip()).toBe("VendasR$ 120");
    chart.finger("touchmove", DAY_X[1]);
    paint();
    expect(chart.tooltip()).toBe("VendasR$ 340");
    chart.finger("touchmove", DAY_X[3]);
    paint();
    expect(chart.tooltip()).toBe("VendasR$ 200");
  });

  it("shows the last day under the finger when it passed several before the screen painted", async () => {
    const chart = await mount();
    chart.finger("touchstart", DAY_X[0]);
    chart.finger("touchmove", DAY_X[1]);
    chart.finger("touchmove", DAY_X[3]);
    expect(chart.tooltip()).toBe("");
    paint();
    expect(chart.tooltip()).toBe("VendasR$ 200");
  });

  it("stays on the day under the finger when it went to the next one and back before the paint", async () => {
    const chart = await mount();
    chart.finger("touchstart", DAY_X[1]);
    paint();
    chart.finger("touchmove", DAY_X[2]);
    chart.finger("touchmove", DAY_X[1]);
    paint();
    expect(chart.tooltip()).toBe("VendasR$ 340");
  });
});

describe("after the finger lifts", () => {
  it("the same day opens again on the next touch", async () => {
    const chart = await mount();
    chart.finger("touchstart", DAY_X[1]);
    paint();
    chart.finger("touchend");
    await chart.expectNoTooltip();
    chart.finger("touchstart", DAY_X[1]);
    paint();
    expect(chart.tooltip()).toBe("VendasR$ 340");
  });

  it("the chart still answers when the finger lifted before the screen painted", async () => {
    const chart = await mount();
    chart.finger("touchstart", DAY_X[1]);
    chart.finger("touchend");
    chart.finger("touchstart", DAY_X[3]);
    paint();
    expect(chart.tooltip()).toBe("VendasR$ 200");
  });
});
