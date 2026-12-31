// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type HeatmapDay, SalesHeatmap } from "../../../charts/sales-heatmap";

/** When the squares of the sales map become visible: the entrance, the weeks that arrive later and the finished map. */

// motion keeps the frame functions it finds when it is imported
vi.hoisted(() => {
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "performance",
    ],
  });
});

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 123,
    parentRef: { current: null },
    resize: () => undefined,
    width: 300,
  }),
}));

vi.mock("@/lib/motion-level", () => ({ useMotionLevel: () => "full" }));

const ENTRANCE_MS = 1600;
const SCALE = /scale/;

const daysOf = (weeks: number): HeatmapDay[] =>
  Array.from({ length: weeks * 7 }, (_, index) => ({
    date: new Date(Date.UTC(2026, 7, 2 + index)).toISOString().slice(0, 10),
    known: true,
    level: 2,
  }));

const mounted: (() => void)[] = [];

afterEach(async () => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  await vi.advanceTimersByTimeAsync(5000);
});

function mount({ still, weeks }: { still: boolean; weeks: number }) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (shown: number) =>
    act(() => {
      root.render(
        createElement(SalesHeatmap, {
          cell: 12,
          days: daysOf(shown),
          focus: null,
          gap: 3,
          onRead: () => undefined,
          still,
          tip: null,
          today: 0,
        })
      );
    });
  render(weeks);
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return { host, render };
}

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const squaresOf = (host: HTMLElement) => [
  ...host.querySelectorAll<SVGRectElement>("rect[style*='cursor: pointer']"),
];

const opacitiesOf = (host: HTMLElement) =>
  squaresOf(host).map((square) => Number(square.style.opacity));

const full = (weeks: number) => Array.from({ length: weeks * 7 }, () => 1);

describe("the entrance of the squares", () => {
  it("starts with no square showing, fades them in and leaves them all full", async () => {
    const { host } = mount({ still: false, weeks: 4 });
    await pass(16);
    expect(squaresOf(host)).toHaveLength(28);
    expect(Math.max(...opacitiesOf(host))).toBeLessThan(0.05);

    await pass(ENTRANCE_MS * 0.75);
    expect(
      opacitiesOf(host).some((opacity) => opacity > 0 && opacity < 1)
    ).toBe(true);
    for (const square of squaresOf(host)) {
      expect(square.parentElement?.getAttribute("style")).not.toMatch(SCALE);
    }

    await pass(ENTRANCE_MS);
    expect(opacitiesOf(host)).toEqual(full(4));
  });

  it("shows the weeks that arrive after the entrance, within a second", async () => {
    const { host, render } = mount({ still: false, weeks: 4 });
    await pass(ENTRANCE_MS * 2);

    render(6);
    await pass(1000);

    expect(opacitiesOf(host)).toEqual(full(6));
  });

  it("draws every square full from the first frames when the map is still", async () => {
    const { host } = mount({ still: true, weeks: 4 });
    await pass(32);
    expect(opacitiesOf(host)).toEqual(full(4));
  });
});
