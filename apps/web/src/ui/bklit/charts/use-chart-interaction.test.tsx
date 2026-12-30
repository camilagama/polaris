// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreaChart, type AreaChartProps } from "../../charts/area-chart";

/**
 * What a person sees of the area chart under the mouse and the fingers: the tooltip and its dot on the day read, and
 * the lit stretch of the line around a day or between two points.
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

/** Waits outside `act`, as the blocks set their state and move their springs on their own timers. */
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
  const render = (next: Partial<AreaChartProps> = {}) =>
    act(() => {
      root.render(
        createElement(AreaChart, {
          data: DATA,
          formatValue: (value: number) => `R$ ${value}`,
          label: "Vendas por dia",
          markers: "all",
          ...next,
        })
      );
    });
  render();
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await settled(() =>
    expect(host.querySelector("[data-chart-marks]")).not.toBeNull()
  );
  holdFrames();

  const drawing = () => {
    const group = host.querySelector("[data-chart-area] svg g[transform]");
    const target = group?.querySelector("rect");
    if (!(group && target)) {
      throw new Error("no drawing");
    }
    const left = Number(
      TRANSLATE_X.exec(group.getAttribute("transform") ?? "")?.[1]
    );
    return { left, target };
  };
  /**
   * The screen paints after what moves the pointer. It does not after what only closes (a press, a lift, a leave):
   * the chart closes at once, and a frame painted there would also run what a late redraw of the blocks asks for.
   */
  const fire = (event: Event, paints: boolean) => {
    act(() => {
      drawing().target.dispatchEvent(event);
    });
    if (paints) {
      paint();
    }
  };
  const mouse = (type: "mousedown" | "mousemove" | "mouseup", x: number) =>
    fire(
      new MouseEvent(type, { bubbles: true, clientX: drawing().left + x }),
      type === "mousemove"
    );
  const leave = () =>
    fire(
      new MouseEvent("mouseout", {
        bubbles: true,
        relatedTarget: document.body,
      }),
      false
    );
  /** The fingers on the drawing after the event, by their position in the plot. */
  const touch = (
    type: "touchcancel" | "touchend" | "touchmove" | "touchstart",
    ...fingers: number[]
  ) => {
    const { left } = drawing();
    fire(
      new TouchEvent(type, {
        bubbles: true,
        cancelable: true,
        touches: fingers.map(
          (x) => ({ clientX: left + x, clientY: 50 }) as Touch
        ),
      }),
      fingers.length > 0
    );
  };

  const tooltip = () =>
    (
      host.querySelector("[data-chart-tooltip-row]")?.parentElement
        ?.textContent ?? ""
    )
      .replaceAll(SPACES, " ")
      .trim();
  /** The lit stretch of the line; null with none. */
  const lit = () => {
    const band = host.querySelector("[data-chart-area] clipPath rect[x]");
    return band
      ? {
          width: Math.round(
            Number.parseFloat(band.getAttribute("width") ?? "")
          ),
          x: Math.round(Number(band.getAttribute("x"))),
        }
      : null;
  };
  /** The dot of the tooltip and the ring of the day it should be on. */
  const expectDotOn = (day: number) =>
    settled(() => {
      const ring = host.querySelectorAll("[data-chart-mark]")[day];
      const dot = [...host.querySelectorAll("[data-chart-area] circle")].find(
        (circle) => !circle.closest("[data-chart-marks]")
      );
      expect(Number(dot?.getAttribute("cx"))).toBeCloseTo(
        Number(ring?.getAttribute("cx")),
        0
      );
      expect(Number(dot?.getAttribute("cy"))).toBeCloseTo(
        Number(ring?.getAttribute("cy")),
        0
      );
    });

  /** The tooltip fades out: it is gone once its lines left the page. */
  const expectNoTooltip = () => settled(() => expect(tooltip()).toBe(""));

  /** New numbers reached the drawing: one ring for each day. */
  const expectDays = (days: number) =>
    settled(() =>
      expect(host.querySelectorAll("[data-chart-mark]")).toHaveLength(days)
    );

  return {
    expectDays,
    expectDotOn,
    expectNoTooltip,
    leave,
    lit,
    mouse,
    render,
    tooltip,
    touch,
  };
}

describe("the day read under the pointer", () => {
  it("is the nearest one, with its own value and the dot on it", async () => {
    const chart = await mount();
    chart.mouse("mousemove", DAY_X[1] + 10);
    expect(chart.tooltip()).toBe("VendasR$ 340");
    await chart.expectDotOn(1);
    chart.mouse("mousemove", DAY_X[2] - 10);
    expect(chart.tooltip()).toBe("VendasR$ 90");
    await chart.expectDotOn(2);
  });

  it("can be the last one", async () => {
    const chart = await mount();
    chart.mouse("mousemove", DAY_X[4]);
    expect(chart.tooltip()).toBe("VendasR$ 60");
  });

  it("is the first one when the finger slides out past the left of the plot", async () => {
    const chart = await mount();
    chart.touch("touchstart", DAY_X[2]);
    chart.touch("touchmove", -30);
    expect(chart.tooltip()).toBe("VendasR$ 120");
  });

  it("follows the mouse that rests on the chart when the period gets fewer days", async () => {
    const chart = await mount();
    chart.mouse("mousemove", DAY_X[4]);
    chart.render({ data: DATA.slice(0, 3) });
    await chart.expectDays(3);
    paint();
    expect(chart.tooltip()).toBe("VendasR$ 90");
  });
});

describe("the finger", () => {
  it("opens the tooltip, takes it along and closes it when it lifts", async () => {
    const chart = await mount();
    chart.touch("touchstart", DAY_X[1]);
    expect(chart.tooltip()).toBe("VendasR$ 340");
    chart.touch("touchmove", DAY_X[3]);
    expect(chart.tooltip()).toBe("VendasR$ 200");
    chart.touch("touchend");
    await chart.expectNoTooltip();
  });

  it("leaves no tooltip when the browser takes the gesture to scroll the page", async () => {
    const chart = await mount();
    chart.touch("touchstart", DAY_X[1]);
    expect(chart.tooltip()).toBe("VendasR$ 340");
    chart.touch("touchcancel");
    await chart.expectNoTooltip();
  });

  it("with a second one lights the stretch between them, with no tooltip, until the fingers lift", async () => {
    const chart = await mount();
    chart.touch("touchstart", DAY_X[3]);
    expect(chart.tooltip()).toBe("VendasR$ 200");
    chart.touch("touchstart", DAY_X[3], DAY_X[1]);
    await chart.expectNoTooltip();
    await settled(() => expect(chart.lit()).toEqual({ width: 260, x: 130 }));
    chart.touch("touchend");
    expect(chart.lit()).toBeNull();
  });
});

describe("dragging the mouse over the line", () => {
  it("lights the stretch from where the button went down, with no tooltip", async () => {
    const chart = await mount();
    chart.mouse("mousemove", DAY_X[1]);
    chart.mouse("mousedown", DAY_X[1]);
    await chart.expectNoTooltip();
    chart.mouse("mousemove", DAY_X[3]);
    await chart.expectNoTooltip();
    await settled(() => expect(chart.lit()).toEqual({ width: 260, x: 130 }));
  });

  it("ends when the button comes up: the tooltip follows the mouse again", async () => {
    const chart = await mount();
    chart.mouse("mousedown", DAY_X[1]);
    chart.mouse("mousemove", DAY_X[3]);
    await settled(() => expect(chart.lit()).toEqual({ width: 260, x: 130 }));
    chart.mouse("mouseup", DAY_X[3]);
    expect(chart.lit()).toBeNull();
    chart.mouse("mousemove", DAY_X[4]);
    expect(chart.tooltip()).toBe("VendasR$ 60");
  });

  it("ends when the mouse leaves the chart", async () => {
    const chart = await mount();
    chart.mouse("mousedown", DAY_X[1]);
    chart.mouse("mousemove", DAY_X[3]);
    await settled(() => expect(chart.lit()).toEqual({ width: 260, x: 130 }));
    chart.leave();
    expect(chart.lit()).toBeNull();
    chart.mouse("mousemove", DAY_X[4]);
    expect(chart.tooltip()).toBe("VendasR$ 60");
  });
});

describe("a chart nobody is pointing at", () => {
  it("closes the tooltip when the mouse leaves, and new numbers do not bring it back", async () => {
    const chart = await mount();
    chart.mouse("mousemove", DAY_X[4]);
    chart.leave();
    await chart.expectNoTooltip();
    chart.render({ data: DATA.slice(0, 3) });
    await chart.expectDays(3);
    paint();
    await chart.expectNoTooltip();
  });
});

describe("a chart that is loading", () => {
  it("answers neither the mouse nor the finger", async () => {
    const chart = await mount();
    chart.render({ loading: true });
    chart.mouse("mousemove", DAY_X[1]);
    await chart.expectNoTooltip();
    chart.touch("touchstart", DAY_X[1]);
    await chart.expectNoTooltip();
  });

  it("does not reopen the tooltip of a finger that already lifted", async () => {
    const chart = await mount();
    chart.touch("touchstart", DAY_X[1]);
    expect(chart.tooltip()).toBe("VendasR$ 340");
    chart.touch("touchend");
    chart.render({ loading: true });
    paint();
    await chart.expectNoTooltip();
  });
});
