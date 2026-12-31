// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RingChart } from "../../charts/ring-chart";

/**
 * The arc of the goal ring as a person sees it: standing still, and frame by frame while it comes in on a desktop.
 */

// before the imports: the animations keep the clock and the frames they find when they load
vi.hoisted(() => {
  vi.useFakeTimers({
    now: new Date("2026-10-23T15:00:00.000Z"),
    toFake: [
      "Date",
      "setTimeout",
      "clearTimeout",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "performance",
    ],
  });
});

const motion = vi.hoisted(() => ({ level: "none" }));
vi.mock("../../../lib/motion-level", () => ({
  useMotionLevel: () => motion.level,
}));

const COLOR = "var(--chart-sales)";
const FRAME_MS = 50;
/** Longer than the entrance. */
const SETTLED_MS = 2500;
const NUMBER = /-?\d+(?:\.\d+)?(?:e-?\d+)?/g;
const PATH_COMMAND = /(?=[MLAZ])/;
/** A corner of an end rounded by half of the 10 px of the ring. */
const ROUND_END = "A5,5,";
const SCALE = /scale\(([\d.]+)\)/;

const mounted: (() => void)[] = [];

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  motion.level = "none";
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(async () => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  // the frames left pending run out, so the next ring finds the animation loop free
  await pass(SETTLED_MS);
});

function mount(progress: number) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      createElement(RingChart, {
        color: COLOR,
        progress,
        size: 112,
        strokeWidth: 10,
      })
    )
  );
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

const arc = (host: Element) =>
  host.querySelector(`path[fill="${COLOR}"]`)?.getAttribute("d") ?? "";

/** Where each command of the path ends, in degrees clockwise from 9 o'clock. */
const angles = (path: string) =>
  path
    .split(PATH_COMMAND)
    .filter((command) => command !== "" && !command.startsWith("Z"))
    .map((command) => (command.match(NUMBER) ?? []).map(Number).slice(-2))
    .map(([x = 0, y = 0]) => {
      const clock = (Math.atan2(x, -y) * 180) / Math.PI;
      // 270 degrees of the clock is where it begins; the hundredth keeps a point on the start from reading as 360
      return ((clock - 270 + 720 + 0.01) % 360) - 0.01;
    });

/** How far the arc reaches. */
const sweep = (path: string) => Math.max(0, ...angles(path));

/** Where the arc begins. */
const start = (path: string) => Math.min(...angles(path));

/** The box that holds what is painted: its size and its ink. */
const painted = (host: Element) =>
  host.querySelector('path[fill="var(--border)"]')?.parentElement as Element &
    ElementCSSInlineStyle;

/** How open the ring is: 1 is its whole size. */
const openness = (host: Element) =>
  Number(SCALE.exec(painted(host).style.transform)?.[1] ?? 1);

async function frames(host: Element) {
  const seen = [{ open: openness(host), path: arc(host) }];
  for (let time = 0; time < SETTLED_MS; time += FRAME_MS) {
    await pass(FRAME_MS);
    seen.push({ open: openness(host), path: arc(host) });
  }
  return seen;
}

describe("a ring standing still", () => {
  it("has its own size and its full color: nothing grows or dims it", async () => {
    const host = mount(0.5);
    await pass(SETTLED_MS);

    expect(openness(host)).toBe(1);
    expect(painted(host).style.opacity).toBe("1");
  });

  it("ends in round tips", () => {
    expect(arc(mount(0.5))).toContain(ROUND_END);
  });

  it("shows the arc of a goal that is only 1% done", () => {
    const path = arc(mount(0.01));

    expect(sweep(path)).toBeCloseTo(3.6, 1);
  });
});

describe("the entrance of the ring on a desktop", () => {
  it("opens the ring from nothing up to its size", async () => {
    motion.level = "full";
    const host = mount(0.5);

    const seen = await frames(host);

    expect(seen[0]?.open).toBe(0);
    expect(seen.some(({ open }) => open > 0.2 && open < 0.8)).toBe(true);
    expect(seen.at(-1)?.open).toBe(1);
  });

  it("grows the arc clockwise from 9 o'clock, with round tips, up to the progress", async () => {
    motion.level = "full";
    const host = mount(0.5);

    const seen = await frames(host);

    expect(seen[0]?.path).toBe("");
    const drawn = seen.filter(({ path }) => path !== "");
    expect(
      drawn.filter(({ path }) => Math.abs(start(path)) > 0.01)
    ).toEqual([]);
    const reaches = drawn.map(({ path }) => sweep(path));
    expect(reaches.at(-1)).toBeCloseTo(180, 5);
    expect(new Set(reaches.filter((reach) => reach < 175)).size).toBeGreaterThan(
      2
    );
    expect(reaches).toEqual([...reaches].sort((a, b) => a - b));
    // an arc shorter than its own tips has them smaller
    const long = drawn.filter(({ path }) => sweep(path) > 20);
    expect(long.filter(({ path }) => !path.includes(ROUND_END))).toEqual([]);
  });
});
