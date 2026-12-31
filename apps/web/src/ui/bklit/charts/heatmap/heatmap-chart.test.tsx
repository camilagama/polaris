// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type HeatmapDay,
  SalesHeatmap,
  type SalesHeatmapProps,
} from "../../../charts/sales-heatmap";

/** The map of the Início as `HeatmapChart` sizes it and brings it in, read on the squares a person sees. */

// the frames of `motion` run on the fake clock, which has to be in place before `motion` is imported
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

const parent = vi.hoisted(() => ({ height: 0, width: 0 }));

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    ...parent,
    parentRef: { current: null },
    resize: () => undefined,
  }),
}));

// a wide screen with no preference for less motion, whatever window the test runs in
vi.mock("@/lib/motion-level", () => ({ useMotionLevel: () => "full" }));

/** `weeks` full weeks from a Sunday, every day known and with sales. */
const daysOf = (weeks: number): HeatmapDay[] =>
  Array.from({ length: weeks * 7 }, (_, index) => ({
    date: new Date(Date.UTC(2026, 7, 2 + index)).toISOString().slice(0, 10),
    known: true,
    level: 2,
  }));

const SIX_WEEKS = daysOf(6);
/** 28 px of weekday names, six weeks of 12 + 3 and 2 px for the rings. */
const WIDTH = 28 + 6 * 15 + 2;
/** 16 px of month names, seven days of 12 + 3 and 2 px for the rings. */
const HEIGHT = 16 + 7 * 15 + 2;
const TRANSLATE = /translate\((-?[\d.]+),\s*(-?[\d.]+)\)/;

const mounted: (() => void)[] = [];

beforeEach(() => {
  Object.assign(parent, { height: HEIGHT, width: 300 });
});

afterEach(async () => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  await passes(2000);
});

function mount(props: Partial<SalesHeatmapProps> = {}) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let current: SalesHeatmapProps = {
    cell: 12,
    days: SIX_WEEKS,
    focus: null,
    gap: 3,
    onRead: () => undefined,
    still: true,
    tip: null,
    today: 0,
    ...props,
  };
  const render = (next: Partial<SalesHeatmapProps> = {}) => {
    current = { ...current, ...next };
    act(() => root.render(<SalesHeatmap {...current} />));
  };
  render();
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return { host, render };
}

/** The time goes by one frame at a time, so that each frame of an animation is drawn. */
async function passes(ms: number) {
  for (let gone = 0; gone < ms; gone += 16) {
    await act(() => vi.advanceTimersByTimeAsync(16));
  }
}

const cellsOf = (host: HTMLElement) => [
  ...host.querySelectorAll<SVGRectElement>("rect[style*='cursor: pointer']"),
];
const boxesOf = (host: HTMLElement) =>
  cellsOf(host).map((cell) =>
    ["x", "y", "width", "height"].map((name) => Number(cell.getAttribute(name)))
  );
/** How much each square shows, from 0 (nothing on the screen) to 1. */
const shownOf = (host: HTMLElement) =>
  cellsOf(host).map((cell) => Number(cell.style.opacity));
const sizeOf = (host: HTMLElement) => {
  const svg = host.querySelector("svg");
  return [
    Number(svg?.getAttribute("width")),
    Number(svg?.getAttribute("height")),
  ];
};

describe("the room the map takes", () => {
  it("holds the whole grid, with room above it and on its left for the names", () => {
    const { host } = mount();
    const [, left, top] =
      host
        .querySelector("svg > g")
        ?.getAttribute("transform")
        ?.match(TRANSLATE) ?? [];
    const boxes = boxesOf(host);
    const [firstX = 0, firstY = 0] = boxes[0] ?? [];
    const [lastX = 0, lastY = 0, side = 0] = boxes.at(-1) ?? [];

    expect(sizeOf(host)).toEqual([WIDTH, HEIGHT]);
    expect([Number(left) + firstX, Number(top) + firstY]).toEqual([28, 19]);
    expect([Number(left) + lastX + side, Number(top) + lastY + side]).toEqual([
      // the last column ends a gap before the 2 px of the right side
      WIDTH - 5,
      HEIGHT - 2,
    ]);
  });

  it("stays as tall as its grid in a box that is taller", () => {
    parent.height = 400;
    const { host } = mount();
    expect(sizeOf(host)).toEqual([WIDTH, HEIGHT]);
  });

  it("is drawn before the box of the card is measured", () => {
    Object.assign(parent, { height: 0, width: 0 });
    const { host } = mount();
    expect(cellsOf(host)).toHaveLength(SIX_WEEKS.length);
    expect(sizeOf(host)).toEqual([WIDTH, HEIGHT]);
  });

  it("moves every square to the new grid when the card allows bigger ones", () => {
    const { host, render } = mount();
    render({ cell: 20, gap: 5 });
    expect(boxesOf(host)).toEqual(
      SIX_WEEKS.map((_, index) => [
        Math.floor(index / 7) * 25,
        (index % 7) * 25 + 5,
        20,
        20,
      ])
    );
  });

  it("paints the finished map at full strength", async () => {
    const { host } = mount();
    await passes(32);
    expect(new Set(shownOf(host))).toEqual(new Set([1]));
    expect(host.querySelector("svg")?.parentElement?.style.opacity).toBe("1");
  });
});

describe("the entrance of the map on a wide screen", () => {
  it("brings the squares in slowly, and leaves them all in full", async () => {
    const { host } = mount({ still: false });

    await passes(400);
    expect(cellsOf(host)).toHaveLength(SIX_WEEKS.length);
    expect(Math.max(...shownOf(host))).toBeLessThan(0.5);

    // some squares are in while others are still coming: the entrance is not cut short
    await passes(350);
    expect(Math.max(...shownOf(host))).toBe(1);
    expect(Math.min(...shownOf(host))).toBeLessThan(0.5);

    // a fade of 450 ms that starts within 690 ms: every square is in before the 1 600 ms of the map end
    await passes(750);
    expect(new Set(shownOf(host))).toEqual(new Set([1]));

    await passes(1000);
    expect(new Set(shownOf(host))).toEqual(new Set([1]));
  });

  it("ends with the whole map, and draws new weeks at once, when the screen stops moving in the middle of the entrance", async () => {
    const { host, render } = mount({ still: false });
    await passes(400);

    render({ still: true });
    await passes(2000);
    expect(new Set(shownOf(host))).toEqual(new Set([1]));

    render({ days: daysOf(8) });
    await passes(32);
    expect(shownOf(host)).toHaveLength(8 * 7);
    expect(new Set(shownOf(host))).toEqual(new Set([1]));
  });

  it("shows the weeks that a wider card adds after the entrance", async () => {
    const { host, render } = mount({ still: false });
    await passes(2500);

    render({ days: daysOf(8) });
    await passes(1000);
    expect(shownOf(host)).toHaveLength(8 * 7);
    expect(new Set(shownOf(host))).toEqual(new Set([1]));
  });
});
