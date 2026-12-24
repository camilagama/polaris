// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type HeatmapDay, SalesHeatmap } from "../../../charts/sales-heatmap";

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 120,
    parentRef: { current: null },
    resize: () => undefined,
    width: 300,
  }),
}));

const WEEKS = 6;
const CELL = 12;
const GAP = 3;
const STEP = CELL + GAP;
const SCALE = /scale/;

// six weeks from a Sunday, across the turn of the quarter and of the year
const DAYS: HeatmapDay[] = Array.from({ length: WEEKS * 7 }, (_, index) => ({
  date: new Date(Date.UTC(2026, 11, 20 + index)).toISOString().slice(0, 10),
  known: true,
  level: ((index % 4) + 1) as HeatmapDay["level"],
}));

const mounted: (() => void)[] = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(SalesHeatmap, {
        cell: CELL,
        days: DAYS,
        focus: null,
        gap: GAP,
        onRead: () => undefined,
        still: true,
        tip: null,
        today: 0,
      })
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

const cellsOf = (host: HTMLElement) => [
  ...host.querySelectorAll<SVGRectElement>("rect[style*='cursor: pointer']"),
];

describe("the grid of the sales heatmap as the screen draws it", () => {
  it("puts one cell per day on a regular grid, with no extra gutter at the turn of the quarter", () => {
    const drawn = cellsOf(mount()).map((cell) =>
      ["x", "y", "width", "height"].map((name) =>
        Number(cell.getAttribute(name))
      )
    );
    const expected = DAYS.map((_, index) => [
      Math.floor(index / 7) * STEP,
      (index % 7) * STEP + GAP,
      CELL,
      CELL,
    ]);
    expect(drawn).toEqual(expected);
  });

  it("makes the drawing as wide as its weeks and margins", () => {
    const svg = mount().querySelector("svg");
    // 28 px of weekday names on the left and 2 px on the right
    expect(Number(svg?.getAttribute("width"))).toBe(28 + WEEKS * STEP + 2);
  });

  it("paints every known day in full, at its own size", async () => {
    const host = mount();
    await act(
      () => new Promise<void>((done) => requestAnimationFrame(() => done()))
    );
    const cells = cellsOf(host);
    expect(cells).toHaveLength(DAYS.length);
    await vi.waitFor(() => {
      for (const cell of cells) {
        expect(cell.getAttribute("fill-opacity")).toBe("1");
        expect(cell.style.opacity).toBe("1");
        expect(cell.parentElement?.getAttribute("style")).not.toMatch(SCALE);
      }
    });
  });
});
