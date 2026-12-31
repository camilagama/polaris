// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Area, type AreaProps } from "./area";
import { AreaChart } from "./area-chart";
import type { LineLoadingPulseStrokeProps } from "./line-loading-pulse";
import { LINE_LOADING_LOOP_PAUSE_MS } from "./line-loading-timing";

/**
 * The pause between two crossings of the loading line: the pulse comes back while the chart is loading, and no timer
 * is left behind by a chart that left the screen or stopped looping.
 */

const stroke = vi.hoisted(() => ({
  props: undefined as LineLoadingPulseStrokeProps | undefined,
}));

// the crossing itself is an animation: the test says when it ends
vi.mock("./line-loading-pulse", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  LineLoadingPulseStroke: (props: LineLoadingPulseStrokeProps) => {
    stroke.props = props;
    return null;
  },
}));
vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 220,
    parentRef: { current: null },
    resize: () => undefined,
    width: 600,
  }),
}));

// happy-dom measures no path, and the pulse is only drawn once the path has a length
Object.defineProperty(
  Object.getPrototypeOf(
    document.createElementNS("http://www.w3.org/2000/svg", "path")
  ),
  "getTotalLength",
  { configurable: true, value: () => 500 }
);

const DATA = [
  { date: new Date("2026-10-17T12:00:00.000Z"), value: 120 },
  { date: new Date("2026-10-18T12:00:00.000Z"), value: 340 },
  { date: new Date("2026-10-19T12:00:00.000Z"), value: 90 },
];

let unmount: (() => void) | undefined;

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-10-23T15:00:00.000Z"),
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  stroke.props = undefined;
});

afterEach(() => {
  unmount?.();
  vi.useRealTimers();
});

function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const show = (area: Partial<AreaProps> = {}) =>
    act(() => {
      root.render(
        createElement(AreaChart, {
          children: createElement(Area, { dataKey: "value", ...area }),
          data: DATA,
          status: "loading",
        })
      );
    });
  show();
  unmount = () => {
    unmount = undefined;
    act(() => root.unmount());
    host.remove();
  };
  return { leave: () => unmount?.(), show };
}

const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const endCrossing = () => act(() => stroke.props?.onCycleComplete?.());

describe("the pause of the loading line", () => {
  it("ends with the line crossing again, one crossing after the other", () => {
    mount();
    expect(stroke.props?.mode).toBe("loop");
    expect(stroke.props?.loopEpoch).toBe(0);

    endCrossing();
    pass(LINE_LOADING_LOOP_PAUSE_MS - 1);
    expect(stroke.props?.loopEpoch).toBe(0);
    pass(1);
    expect(stroke.props?.loopEpoch).toBe(1);

    endCrossing();
    pass(LINE_LOADING_LOOP_PAUSE_MS);
    expect(stroke.props?.loopEpoch).toBe(2);
  });

  it("leaves no timer behind a chart that left the screen", () => {
    const chart = mount();
    const before = vi.getTimerCount();
    endCrossing();
    expect(vi.getTimerCount()).toBe(before + 1);

    chart.leave();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not restart a line that stopped looping", () => {
    const chart = mount();
    const before = vi.getTimerCount();
    endCrossing();

    chart.show({ loadingPulseMode: "exit" });

    expect(stroke.props?.mode).toBe("exit");
    expect(vi.getTimerCount()).toBe(before);
    pass(LINE_LOADING_LOOP_PAUSE_MS);
    expect(stroke.props?.loopEpoch).toBe(0);
  });
});
