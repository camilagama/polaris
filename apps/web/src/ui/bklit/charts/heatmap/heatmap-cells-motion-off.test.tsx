// @vitest-environment happy-dom
import { MotionConfig } from "motion/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChartStatus } from "../chart-phase";
import {
  HEATMAP_DEFAULT_LOADING_CELL_MAX_OPACITY,
  HEATMAP_LOADING_BASE_CELL_OPACITY,
  heatmapLoadingCellParticipates,
} from "./heatmap-animation";
import { HeatmapCells } from "./heatmap-cells";
import { HeatmapChart } from "./heatmap-chart";
import type { HeatmapColumn } from "./heatmap-context";

/** What the squares show when the motion is turned off while they are still moving. */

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

const FRAME_MS = 16;
/** Longer than the entrance, the conceal and the longest step of the pulse. */
const OVER_MS = 2500;
const WEEKS = 4;
const RANDOMNESS = 0.5;

const DATA: HeatmapColumn[] = Array.from({ length: WEEKS }, (_, week) => ({
  bin: week,
  bins: Array.from({ length: 7 }, (_, day) => ({
    bin: day,
    count: 2,
    date: new Date(Date.UTC(2026, 7, 2 + week * 7 + day)),
  })),
}));

/** In the order the squares are drawn: week by week, Sunday first. */
const PARTICIPATES = DATA.flatMap((_, week) =>
  Array.from({ length: 7 }, (_, day) =>
    heatmapLoadingCellParticipates(week, day, RANDOMNESS)
  )
);

const all = (opacity: number) => PARTICIPATES.map(() => opacity);
/** The still loading map: the squares that would pulse stay empty, the others keep the base. */
const STILL_LOADING_LAYER = PARTICIPATES.map((participates) =>
  participates ? 0 : HEATMAP_LOADING_BASE_CELL_OPACITY
);

const mounted: (() => void)[] = [];

const pass = async (ms: number) => {
  for (let gone = 0; gone < ms; gone += FRAME_MS) {
    await act(() => vi.advanceTimersByTimeAsync(FRAME_MS));
  }
};

afterEach(async () => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  await pass(OVER_MS);
});

function mount(initialStatus: ChartStatus) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let status = initialStatus;
  let moving = true;
  const render = (next: { moving?: boolean; status?: ChartStatus } = {}) => {
    status = next.status ?? status;
    moving = next.moving ?? moving;
    act(() =>
      root.render(
        <MotionConfig reducedMotion={moving ? "never" : "always"}>
          <HeatmapChart
            animate={moving}
            data={DATA}
            loadingCellRandomness={RANDOMNESS}
            status={status}
          >
            <HeatmapCells />
          </HeatmapChart>
        </MotionConfig>
      )
    );
  };
  render();
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return { host, render };
}

const opacitiesOf = (host: HTMLElement, selector: string) =>
  [...host.querySelectorAll<SVGRectElement>(selector)].map((square) =>
    Number(square.style.opacity)
  );
/** The squares of the data. */
const squaresOf = (host: HTMLElement) =>
  opacitiesOf(host, "rect.visx-heatmap-rect:not([pointer-events])");
/** The layer over them: the loading base and the pulse. */
const layerOf = (host: HTMLElement) =>
  opacitiesOf(host, "rect.visx-heatmap-rect[pointer-events='none']");

/** The next frame, and again once whatever was moving would have ended. */
async function expectAtOnceAndForGood(
  host: HTMLElement,
  squares: number[],
  layer: number[]
) {
  await pass(FRAME_MS);
  expect(squaresOf(host)).toEqual(squares);
  expect(layerOf(host)).toEqual(layer);

  await pass(OVER_MS);
  expect(squaresOf(host)).toEqual(squares);
  expect(layerOf(host)).toEqual(layer);
}

describe("the motion turned off while the squares move", () => {
  it("shows every square in full in the middle of the entrance", async () => {
    const { host, render } = mount("ready");
    await pass(400);
    expect(Math.min(...squaresOf(host))).toBeLessThan(0.5);

    render({ moving: false });

    await expectAtOnceAndForGood(host, all(1), all(0));
  });

  it("shows every square in full in the middle of the entrance that follows the loading", async () => {
    const { host, render } = mount("loading");
    await pass(1000);
    render({ status: "ready" });
    await pass(400);
    expect(Math.min(...squaresOf(host))).toBeLessThan(0.5);

    render({ moving: false });

    await expectAtOnceAndForGood(host, all(1), all(0));
  });

  it("empties every square at once while they fade out into the loading", async () => {
    const { host, render } = mount("ready");
    await pass(OVER_MS);
    render({ status: "loading" });
    await pass(200);
    expect(Math.max(...squaresOf(host))).toBeGreaterThan(0.5);

    render({ moving: false });

    await expectAtOnceAndForGood(host, all(0), STILL_LOADING_LAYER);
  });

  it("stops the pulse of the loading on the still map", async () => {
    const { host, render } = mount("loading");
    await pass(1000);
    const pulsing = layerOf(host).filter((_, index) => PARTICIPATES[index]);
    expect(Math.max(...pulsing)).toBeGreaterThan(0);
    expect(Math.max(...pulsing)).toBeLessThanOrEqual(
      HEATMAP_DEFAULT_LOADING_CELL_MAX_OPACITY
    );

    render({ moving: false });

    await expectAtOnceAndForGood(host, all(0), STILL_LOADING_LAYER);
  });
});
