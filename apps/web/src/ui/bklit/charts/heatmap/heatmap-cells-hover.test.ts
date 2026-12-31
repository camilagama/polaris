// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type HeatmapDay, SalesHeatmap } from "../../../charts/sales-heatmap";

/** Which day the sales map reads as the mouse leaves a square without leaving the map. */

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

const DAYS: HeatmapDay[] = Array.from({ length: 4 * 7 }, (_, index) => ({
  date: new Date(Date.UTC(2026, 7, 2 + index)).toISOString().slice(0, 10),
  known: true,
  level: 2,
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
        today: 0,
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

const squaresOf = (host: HTMLElement) => [
  ...host.querySelectorAll<SVGRectElement>("rect[style*='cursor: pointer']"),
];

describe("the mouse leaving a square", () => {
  it("stops reading the day, still inside the map", () => {
    const { host, onRead } = mount();
    const square = squaresOf(host)[10];
    act(() => {
      square?.dispatchEvent(
        new PointerEvent("pointerover", { bubbles: true })
      );
    });
    expect(onRead.mock.lastCall).toEqual([10]);

    // on to the bare drawing: the gap, a month or a weekday
    act(() => {
      square?.dispatchEvent(
        new PointerEvent("pointerout", {
          bubbles: true,
          relatedTarget: host.querySelector("svg"),
        })
      );
    });

    expect(onRead.mock.lastCall).toEqual([null]);
  });
});
