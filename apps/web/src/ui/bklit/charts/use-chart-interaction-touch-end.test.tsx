// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreaChart, type AreaChartProps } from "../../charts/area-chart";

/**
 * The box of values of the area chart once the finger is gone, and the chart under one or two fingers, also when the
 * period or the width of the screen changes.
 */

const screen = vi.hoisted(() => ({ width: 600 }));

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 220,
    parentRef: { current: null },
    resize: () => undefined,
    width: screen.width,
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
/** The same days with other numbers. */
const OTHER_DATA = DATA.map((day) => ({ ...day, value: day.value + 1 }));
/** Where each day sits in the plot: 520 px between the first and the last one. */
const DAY_X = [0, 130, 260, 390, 520] as const;
/** On a screen this narrow the plot has 280 px: the place of the second day is then nearest to the third. */
const NARROW = 360;
const TRANSLATE_X = /translate\((\d+)/;
const SPACES = /\s+/g;

const mounted: (() => void)[] = [];
const frames = new Map<number, FrameRequestCallback>();

beforeEach(() => {
  screen.width = 600;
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
  let props: AreaChartProps = {
    data: DATA,
    formatValue: (value: number) => `R$ ${value}`,
    label: "Vendas por dia",
    markers: "all",
  };
  const render = (next: Partial<AreaChartProps> = {}) => {
    props = { ...props, ...next };
    act(() => {
      root.render(createElement(AreaChart, props));
    });
  };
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
  const fire = (event: Event) => {
    act(() => {
      drawing().target.dispatchEvent(event);
    });
  };
  const mouse = (type: "mousedown" | "mousemove" | "mouseup", x: number) =>
    fire(new MouseEvent(type, { bubbles: true, clientX: drawing().left + x }));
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
      })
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
  // the box fades out: it is gone once its lines left the page
  const expectNoTooltip = () => settled(() => expect(tooltip()).toBe(""));

  /** New numbers or a new width reach the drawing, and the screen paints what they ask for. */
  const change = async (next: Partial<AreaChartProps> = {}) => {
    render(next);
    // the two side margins of the plot take 80 px of the screen
    await settled(() =>
      expect(drawing().target.getAttribute("width")).toBe(
        String(screen.width - 80)
      )
    );
    paint();
  };

  return { change, expectNoTooltip, lit, mouse, paint, tooltip, touch };
}

type Chart = Awaited<ReturnType<typeof mount>>;

/** A finger reads the second day, slides to the fourth and leaves the screen the given way. */
async function fingerGone(chart: Chart, way: "touchcancel" | "touchend") {
  chart.touch("touchstart", DAY_X[1]);
  chart.paint();
  expect(chart.tooltip()).toBe("VendasR$ 340");
  chart.touch("touchmove", DAY_X[3]);
  chart.paint();
  expect(chart.tooltip()).toBe("VendasR$ 200");
  chart.touch(way);
  await chart.expectNoTooltip();
}

describe.each([
  ["a finger that lifted", "touchend"],
  ["a touch the system cancelled", "touchcancel"],
] as const)("after %s", (_, way) => {
  it("stays closed when another period arrives", async () => {
    const chart = await mount();
    await fingerGone(chart, way);
    await chart.change({ data: OTHER_DATA });
    await chart.expectNoTooltip();
  });

  it("stays closed when the screen gets narrower", async () => {
    const chart = await mount();
    await fingerGone(chart, way);
    screen.width = NARROW;
    await chart.change();
    await chart.expectNoTooltip();
  });
});

describe("after a short tap", () => {
  it("stays closed, even with the mouse events the browser makes up after it", async () => {
    const chart = await mount();
    chart.touch("touchstart", DAY_X[1]);
    chart.paint();
    chart.touch("touchend");
    // what Chromium sends after a tap, in one go: no frame is painted between them
    chart.mouse("mousemove", DAY_X[1]);
    chart.mouse("mousedown", DAY_X[1]);
    chart.mouse("mouseup", DAY_X[1]);
    await chart.expectNoTooltip();
    await chart.change({ data: OTHER_DATA });
    await chart.expectNoTooltip();
  });
});

describe("with the finger still on the chart", () => {
  it("goes to the day that is under it when a period with fewer days arrives", async () => {
    const chart = await mount();
    chart.touch("touchstart", DAY_X[4]);
    chart.paint();
    expect(chart.tooltip()).toBe("VendasR$ 60");
    await chart.change({ data: DATA.slice(0, 3) });
    // the box of the old period is closed first: the lines read while it fades out are not the answer
    await settled(() => expect(chart.tooltip()).toBe("VendasR$ 90"));
    expect(chart.lit()).not.toBeNull();
  });

  it("goes to the day that is under it when the screen gets narrower", async () => {
    const chart = await mount();
    chart.touch("touchstart", DAY_X[0]);
    chart.touch("touchmove", DAY_X[1]);
    chart.paint();
    expect(chart.tooltip()).toBe("VendasR$ 340");
    screen.width = NARROW;
    await chart.change();
    expect(chart.tooltip()).toBe("VendasR$ 90");
    expect(chart.lit()).not.toBeNull();
  });
});

describe("moving on the chart", () => {
  it("with two fingers lights the stretch between where they are now", async () => {
    const chart = await mount();
    chart.touch("touchstart", DAY_X[1], DAY_X[2]);
    await settled(() => expect(chart.lit()).toEqual({ width: 130, x: 130 }));
    chart.touch("touchmove", DAY_X[4], DAY_X[2]);
    chart.paint();
    await settled(() => expect(chart.lit()).toEqual({ width: 260, x: 260 }));
    await chart.expectNoTooltip();
  });

  it("with one finger reads the day and lights no stretch between two points", async () => {
    const chart = await mount();
    chart.touch("touchstart", DAY_X[1]);
    chart.paint();
    await settled(() => expect(chart.lit()).not.toBeNull());
    const aroundSecondDay = chart.lit();
    chart.touch("touchmove", DAY_X[3]);
    chart.paint();
    expect(chart.tooltip()).toBe("VendasR$ 200");
    // the stretch around the day read travels with the finger and keeps its size: it does not grow from the start
    await settled(() =>
      expect(chart.lit()?.x).toBeGreaterThan(aroundSecondDay?.x ?? 0)
    );
    expect(chart.lit()?.width).toBe(aroundSecondDay?.width);
  });
});

describe("a chart that starts loading under two fingers", () => {
  it("opens no box while it loads", async () => {
    const chart = await mount();
    chart.touch("touchstart", DAY_X[1]);
    chart.paint();
    chart.touch("touchstart", DAY_X[1], DAY_X[3]);
    await chart.expectNoTooltip();
    await chart.change({ loading: true });
    await chart.expectNoTooltip();
  });
});
