// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type HeatmapDay, SalesHeatmap } from "./sales-heatmap";

/**
 * Which day of the rhythm map the mouse and the finger read. happy-dom lays nothing out, so the drawing starts at the
 * corner of the window: with a cell of 12 and a gap of 3, column `c` and row `r` are centered on
 * (28 + 15c + 6, 16 + 3 + 15r + 6).
 */

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 123,
    parentRef: { current: null },
    resize: () => undefined,
    width: 300,
  }),
}));

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

const WEEKS = 4;
/** Tuesday of the last week is today: what comes after it is not known yet. */
const TODAY = 23;
const DAYS: HeatmapDay[] = Array.from({ length: WEEKS * 7 }, (_, index) => ({
  date: new Date(Date.UTC(2026, 9, 4 + index)).toISOString().slice(0, 10),
  known: index <= TODAY,
  level: index <= TODAY ? 1 : 0,
}));

const at = (column: number, row: number) => ({
  clientX: 28 + 15 * column + 6,
  clientY: 16 + 3 + 15 * row + 6,
});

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
  const onRead = vi.fn<(index: number | null, touch?: boolean) => void>();
  act(() => {
    root.render(
      createElement(SalesHeatmap, {
        cell: 12,
        days: DAYS,
        focus: null,
        gap: 3,
        onRead,
        still: true,
        tip: null,
        today: TODAY,
      })
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  onRead.mockClear();
  return { host, onRead };
}

function hover(host: HTMLElement, index: number) {
  const cell = host.querySelectorAll("rect[style*='cursor: pointer']")[index];
  act(() => {
    cell?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
  });
}

function press(
  host: HTMLElement,
  type: "pointerdown" | "pointermove",
  where: { clientX: number; clientY: number },
  pointerType = "touch"
) {
  act(() => {
    host
      .querySelector("svg")
      ?.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerType, ...where })
      );
  });
}

describe("the mouse over the map", () => {
  it("reads the day of the cell under it, a column per week", () => {
    const { host, onRead } = mount();
    hover(host, 10);
    expect(onRead.mock.calls).toEqual([[10]]);
    hover(host, 16);
    expect(onRead.mock.lastCall).toEqual([16]);
  });

  it("reads no day over a day still to come", () => {
    const { host, onRead } = mount();
    hover(host, 10);
    hover(host, TODAY + 2);
    expect(onRead.mock.lastCall).toEqual([null]);
  });
});

describe("a finger on the map", () => {
  it("reads the day it touches, and says it was a finger", () => {
    const { host, onRead } = mount();
    press(host, "pointerdown", at(2, 3));
    expect(onRead.mock.calls).toEqual([[17, true]]);
  });

  it("follows the finger as it drags", () => {
    const { host, onRead } = mount();
    press(host, "pointermove", at(1, 4));
    expect(onRead.mock.calls).toEqual([[11, true]]);
  });

  it("leaves a mouse press to the cells", () => {
    const { host, onRead } = mount();
    press(host, "pointerdown", at(2, 3), "mouse");
    expect(onRead).not.toHaveBeenCalled();
  });

  it("stays on the last week when the finger passes its right edge", () => {
    const { host, onRead } = mount();
    press(host, "pointermove", at(WEEKS, 1));
    expect(onRead.mock.calls).toEqual([[22, true]]);
  });

  it("stays on Saturday when the finger passes under the map", () => {
    const { host, onRead } = mount();
    press(host, "pointermove", at(1, 7));
    expect(onRead.mock.calls).toEqual([[13, true]]);
  });

  it("reads nothing on a day still to come", () => {
    const { host, onRead } = mount();
    press(host, "pointerdown", at(3, 5));
    expect(onRead).not.toHaveBeenCalled();
  });
});
