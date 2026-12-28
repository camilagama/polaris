// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RingChart, type RingChartProps } from "./ring-chart";

/** The ring as it stands in the page: the arc, the track, the mark, and the box a fluid ring follows. */

const motion = vi.hoisted(() => ({ level: "none" }));

vi.mock("../../lib/motion-level", () => ({
  useMotionLevel: () => motion.level,
}));

/** The side the browser gives the box of the ring. */
let boxSide = 0;

/** The elements being watched, by observer. */
const observers = new Map<FakeResizeObserver, Element>();

class FakeResizeObserver {
  private readonly callback: () => void;
  constructor(callback: () => void) {
    this.callback = callback;
  }
  observe(target: Element) {
    observers.set(this, target);
  }
  unobserve() {
    observers.delete(this);
  }
  disconnect() {
    observers.delete(this);
  }
  fire() {
    this.callback();
  }
}

/** The box changes size, as with a new letter. */
function resize(side: number) {
  boxSide = side;
  act(() => {
    for (const [observer, target] of observers) {
      if (target.hasAttribute("data-ring-chart")) {
        observer.fire();
      }
    }
  });
}

const mounted: (() => void)[] = [];

beforeEach(() => {
  motion.level = "none";
  boxSide = 0;
  observers.clear();
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(
    () => boxSide
  );
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const BASE: RingChartProps = {
  color: "var(--chart-sales)",
  progress: 0.5,
  size: 112,
  strokeWidth: 10,
};

function mount(props: Partial<RingChartProps> = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const update = (next: Partial<RingChartProps>) =>
    act(() => root.render(createElement(RingChart, { ...BASE, ...next })));
  update(props);
  let live = true;
  const unmount = () => {
    if (live) {
      live = false;
      act(() => root.unmount());
      host.remove();
    }
  };
  mounted.push(unmount);
  return { host, unmount, update };
}

const arc = (host: Element, color = "var(--chart-sales)") =>
  host.querySelector(`path[fill="${color}"]`)?.getAttribute("d") ?? null;

const RADIUS = /A([\d.]+),/g;

/** The outer and inner radius of the track, a whole annulus. */
function radii(host: Element) {
  const track = host.querySelector('path[fill="var(--border)"]');
  const found = [...(track?.getAttribute("d") ?? "").matchAll(RADIUS)];
  return [...new Set(found.map((match) => Number(match[1])))];
}

const drawingSide = (host: Element) =>
  host.querySelector("svg:not([data-ring-marker])")?.getAttribute("width");

const POINT = /(-?[\d.]+),(-?[\d.]+)/g;

/** Where the mark ends, past the outer edge of the arc. */
function markEnd(host: Element) {
  const line = host.querySelector("[data-ring-marker] path")?.getAttribute("d");
  const [, end] = [...(line ?? "").matchAll(POINT)];
  return [Number(end?.[1]), Number(end?.[2])];
}

const boxStyle = (host: Element) =>
  (host.querySelector("[data-ring-chart]") as HTMLElement).style;

describe("the mark on the ring", () => {
  it.each([
    ["0, where the arc begins", 0],
    ["below 0, held where the arc begins", -0.25],
    ["above 1, held where the arc ends", 1.25],
  ])("is drawn at %s", (_case, marker) => {
    const { host } = mount({ marker });
    // 9 o'clock of a ring of 112 px, 3 px past the arc of radius 48
    const [x, y] = markEnd(host);
    expect(x).toBeCloseTo(56 - 51, 5);
    expect(y).toBeCloseTo(56, 5);
  });
});

describe("a ring that stays on the screen", () => {
  it("redraws the arc when the progress changes", () => {
    const { host, update } = mount({ progress: 0.3 });
    const before = arc(host);
    update({ progress: 0.8 });
    expect(arc(host)).not.toBe(before);
    expect(arc(host)).toBe(arc(mount({ progress: 0.8 }).host));
  });

  it("repaints the arc when the color changes", () => {
    const { host, update } = mount();
    update({ color: "var(--chart-result)" });
    expect(arc(host, "var(--chart-result)")).not.toBeNull();
    expect(arc(host)).toBeNull();
  });

  it("paints the track in the color the screen asks for", () => {
    const { host } = mount({ track: "var(--chart-heat-1)" });
    expect(boxStyle(host).getPropertyValue("--border")).toBe(
      "var(--chart-heat-1)"
    );
  });

  it("is 10 px wide at the edge of its 112 px square", () => {
    expect(radii(mount().host)).toEqual([48, 38]);
  });
});

describe("the entrance of the ring", () => {
  it("is played at the full level of motion: the arc is not there yet", () => {
    motion.level = "full";
    const { host } = mount();
    expect(radii(host)).toEqual([48, 38]);
    expect(arc(host)).toBeNull();
  });

  it.each(["essential", "none"])(
    "is not played at the %s level of motion: the arc is there at once",
    (level) => {
      motion.level = level;
      expect(arc(mount().host)).not.toBeNull();
    }
  );
});

describe("a fluid ring", () => {
  const fluid = { fluid: true, marker: 0.5 };

  it("grows with the letter: box in rem, drawing, arc, margin and mark at twice the size", () => {
    boxSide = 224;
    const { host } = mount(fluid);
    expect(boxStyle(host).width).toBe("7rem");
    expect(drawingSide(host)).toBe("224");
    expect(radii(host)).toEqual([96, 76]);
    expect(markEnd(host)[0]).toBeCloseTo(112 + 99, 5);
  });

  it("keeps the margin of 8 px with a smaller letter, so the mark still crosses the arc", () => {
    boxSide = 84;
    const { host } = mount(fluid);
    expect(radii(host)).toEqual([34, 26.5]);
    expect(markEnd(host)[0]).toBeCloseTo(42 + 37, 5);
  });

  it("reads the box again when it changes", () => {
    boxSide = 112;
    const { host } = mount(fluid);
    resize(140);
    expect(drawingSide(host)).toBe("140");
  });

  it("keeps the drawing while the box has no width", () => {
    boxSide = 112;
    const { host } = mount(fluid);
    resize(0);
    expect(drawingSide(host)).toBe("112");
    expect(arc(host)).not.toBeNull();
  });

  it("stops watching the box when it leaves the screen", () => {
    boxSide = 112;
    const { unmount } = mount(fluid);
    expect(observers.size).toBe(1);
    unmount();
    expect(observers.size).toBe(0);
  });
});
