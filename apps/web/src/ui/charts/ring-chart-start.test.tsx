// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RingChart } from "./ring-chart";

vi.mock("../../lib/motion-level", () => ({
  useMotionLevel: () => "none",
}));

const COLOR = "var(--chart-sales)";
const CENTER = 56;
const NUMBER = /-?\d+(?:\.\d+)?(?:e-?\d+)?/g;
const PATH_COMMAND = /(?=[MLAZ])/;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = () => undefined;
      disconnect = () => undefined;
    }
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Clockwise from 12 o'clock, in degrees from 0 to 360, of a point around the center. */
const clockAngle = (x: number, y: number) =>
  ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;

function mount(progress: number) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      createElement(RingChart, {
        color: COLOR,
        marker: 0,
        progress,
        size: 2 * CENTER,
        strokeWidth: 10,
      })
    )
  );
  return {
    host,
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

/**
 * The middle of the end where the arc begins. A short arc with round ends is a thin annular sector, so the average of
 * the points its path goes through, drawn around the center of the ring, sits at half its sweep.
 */
function arcMiddle(host: Element) {
  const d =
    host.querySelector(`path[fill="${COLOR}"]`)?.getAttribute("d") ?? "";
  const points = d
    .split(PATH_COMMAND)
    .filter((command) => !command.startsWith("Z"))
    .map((command) => (command.match(NUMBER) ?? []).map(Number).slice(-2))
    .map(([x = 0, y = 0]) => clockAngle(x, y));
  return points.reduce((sum, angle) => sum + angle, 0) / points.length;
}

/** Where the mark is drawn: the angle of its outer end. */
function markAngle(host: Element) {
  const line =
    host.querySelector("[data-ring-marker] path")?.getAttribute("d") ?? "";
  const [x = 0, y = 0] = (line.match(NUMBER) ?? []).map(Number).slice(-2);
  return clockAngle(x - CENTER, y - CENTER);
}

describe("the start of the arc", () => {
  it("is the point the mark counts from: 9 o'clock", () => {
    // 2% of the way round is 7.2 degrees, so the middle of the arc is 3.6 degrees past its start
    const { host, unmount } = mount(0.02);

    expect(markAngle(host)).toBeCloseTo(270, 5);
    expect(arcMiddle(host)).toBeCloseTo(270 + 3.6, 0);
    unmount();
  });
});
