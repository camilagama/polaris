// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Sparkline, type SparklineProps } from "./sparkline";

/** The small line of a card as it is drawn and read, with the pointer and with the day the card says. */

const motion = vi.hoisted(() => ({ level: "none" }));
vi.mock("../../lib/motion-level", () => ({
  useMotionLevel: () => motion.level,
}));

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

const SVG = "http://www.w3.org/2000/svg";
/** The entrance of the drawing is an animation of the element: this one records what it is asked to play. */
const played = vi.fn((_keyframes: Keyframe[]) => ({ cancel: () => undefined }));
const group = Object.getPrototypeOf(document.createElementNS(SVG, "g"));

const mounted: (() => void)[] = [];

beforeEach(() => {
  motion.level = "none";
  played.mockClear();
  Object.defineProperty(group, "animate", {
    configurable: true,
    value: played,
  });
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  Reflect.deleteProperty(group, "animate");
});

/** Five days in a box of 100 px: the points are at 4, 27, 50, 73 and 96. */
const VALUES = [10, 40, 20, 50, 30];

function mount(props: Partial<SparklineProps> = {}) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (next: Partial<SparklineProps> = {}) =>
    act(() => {
      root.render(
        createElement(Sparkline, {
          values: VALUES,
          width: 100,
          ...props,
          ...next,
        })
      );
    });
  render();
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return { host, render };
}

const line = (host: HTMLElement) =>
  host.querySelector("path[pathLength]")?.getAttribute("d") ?? "";
const FIRST_POINT = /^M[\d.]+,([\d.]+)/;
const firstHeight = (host: HTMLElement) =>
  Number(FIRST_POINT.exec(line(host))?.[1]);
/** The dots on the drawing: at rest the one of the last value, in a reading the one of the point read. */
const dots = (host: HTMLElement) =>
  [...host.querySelectorAll("circle")].map((dot) =>
    Number(dot.getAttribute("cx"))
  );
const crosshair = (host: HTMLElement) => host.querySelector("svg line");
/** The strength of the color at the top of the fill under the line. */
const fill = (host: HTMLElement) =>
  Number(host.querySelector("stop")?.getAttribute("stop-opacity"));

const pointer = (host: HTMLElement, type: string, clientX = 0) =>
  act(() => {
    host
      .querySelector("svg")
      ?.dispatchEvent(
        new PointerEvent(type, { bubbles: true, clientX, relatedTarget: null })
      );
  });

describe("the drawing of a small line", () => {
  it("is as tall as the card asks", () => {
    const { host } = mount({ height: 56 });
    expect(host.querySelector("svg")?.getAttribute("height")).toBe("56");
  });

  it("is in the color the card gives, the line and the dot of the last value", () => {
    const { host } = mount({ color: "var(--destructive)" });
    expect(host.querySelector("path[pathLength]")?.getAttribute("stroke")).toBe(
      "var(--destructive)"
    );
    expect(host.querySelector("circle")?.getAttribute("fill")).toBe(
      "var(--destructive)"
    );
  });

  it("has a dot on the last value at rest", () => {
    const { host } = mount();
    expect(dots(host)).toEqual([96]);
  });

  it("has a fill under a line that moves, and none under a flat one", () => {
    expect(fill(mount().host)).toBeGreaterThan(0);
    // the first value is repeated, the others are not: the line still moves
    expect(fill(mount({ values: [10, 10, 30] }).host)).toBeGreaterThan(0);
    expect(fill(mount({ values: [20, 20, 20] }).host)).toBe(0);
  });

  it("draws the new values, even when there are as many as before", () => {
    const values = [50, 10, 40, 30, 20];
    const { host, render } = mount();
    render({ values });
    expect(line(host)).toBe(line(mount({ values }).host));
  });

  it("starts from zero for a sum and from the lowest value otherwise", () => {
    const values = [90, 100];
    // the floor of the drawing is at 28 px: from zero, 90 of 100 stays near the top
    expect(firstHeight(mount({ values }).host)).toBe(28);
    expect(firstHeight(mount({ domain: "range", values }).host)).toBe(28);
    expect(firstHeight(mount({ domain: "zero", values }).host)).toBeLessThan(
      10
    );
  });
});

/** How many times the drawing was asked to come in, wiping from the left. */
const entrances = () =>
  played.mock.calls.filter(([keyframes]) => "clipPath" in (keyframes[0] ?? {}))
    .length;

describe("the entrance of a small line", () => {
  it("plays at the full level of motion", () => {
    motion.level = "full";
    mount();
    expect(entrances()).toBe(1);
  });

  it.each(["essential", "none"])("does not play at the %s level", (level) => {
    motion.level = level;
    mount();
    expect(entrances()).toBe(0);
  });

  it("does not play when the card asks for the finished drawing", () => {
    motion.level = "full";
    mount({ still: true });
    expect(entrances()).toBe(0);
  });
});

describe("reading a small line", () => {
  it("tells the card the point under the pointer, and that it left", () => {
    const onRead = vi.fn();
    const { host } = mount({ onRead });
    pointer(host, "pointermove", 50);
    expect(onRead).toHaveBeenLastCalledWith(2);
    pointer(host, "pointerout");
    expect(onRead).toHaveBeenLastCalledWith(null);
  });

  it("tells whoever the card listens with now", () => {
    const before = vi.fn();
    const now = vi.fn();
    const { host, render } = mount({ onRead: before });
    render({ onRead: now });
    pointer(host, "pointermove", 27);
    expect(now).toHaveBeenCalledWith(1);
    expect(before).not.toHaveBeenCalled();
  });

  it.each([
    [0, 4],
    [1, 27],
  ])("marks the point %i the card says is read", (readIndex, x) => {
    const { host } = mount({ onRead: () => undefined, readIndex });
    expect(crosshair(host)).not.toBeNull();
    expect(dots(host)).toEqual([x]);
  });

  it("does not follow the pointer when nobody writes what it reads", () => {
    const { host } = mount();
    pointer(host, "pointermove", 27);
    expect(crosshair(host)).toBeNull();
    expect(dots(host)).toEqual([96]);
  });
});
