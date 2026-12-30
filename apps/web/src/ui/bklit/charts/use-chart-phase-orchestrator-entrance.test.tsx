// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "../../charts/area-chart";

/**
 * The entrance of the app's area chart, frame by frame: the line comes in from the left, and the rings of the days only
 * come once it is whole, also when a chart finished at once on a phone width is widened to a desktop.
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

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 220,
    parentRef: { current: null },
    resize: () => undefined,
    width: 600,
  }),
}));

const motion = vi.hoisted(() => ({ level: "full" }));
vi.mock("../../../lib/motion-level", () => ({
  useMotionLevel: () => motion.level,
}));

const FRAME_MS = 50;
/** Longer than the entrance. */
const SETTLED_MS = 2000;
const LAST_POINT = /([\d.]+),[\d.-]+Z?$/;

const mounted: (() => void)[] = [];

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  motion.level = "full";
});

afterEach(async () => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  // the frames left pending run out, so the next chart finds the animation loop free
  await pass(SETTLED_MS);
});

function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const show = () =>
    act(() => {
      root.render(
        createElement(AreaChart, {
          data: [
            { label: "21/10", value: 10 },
            { label: "22/10", value: 30 },
            { label: "23/10", value: 20 },
          ],
          formatValue: String,
          label: "Vendas por dia",
          markers: "all",
        })
      );
    });
  show();
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return { host, show };
}

/** How many rings are on the screen, and whether the window of the entrance already reaches the last day of the line. */
function frame(host: HTMLElement) {
  const window = host.querySelector("[data-chart-area] clipPath rect");
  const path =
    host
      .querySelector(
        "[data-chart-area] path[stroke='var(--chart-line-primary)']"
      )
      ?.getAttribute("d") ?? "";
  const lastDay = Number(LAST_POINT.exec(path)?.[1]);
  const reach = window
    ? Number(window.getAttribute("x")) +
      Number.parseFloat(window.getAttribute("width") ?? "0")
    : Number.POSITIVE_INFINITY;
  return {
    rings: host.querySelectorAll("[data-chart-mark]").length,
    whole: reach >= lastDay,
  };
}

async function frames(host: HTMLElement) {
  const seen = [frame(host)];
  for (let time = 0; time < SETTLED_MS; time += FRAME_MS) {
    await pass(FRAME_MS);
    seen.push(frame(host));
  }
  return seen;
}

/** The frames with rings floating over a line that is not there yet. */
const early = (seen: ReturnType<typeof frame>[]) =>
  seen.filter(({ rings, whole }) => rings > 0 && !whole);

/** The frame before the first one with rings: a line that only pops in with them had no entrance. */
const beforeRings = (seen: ReturnType<typeof frame>[]) =>
  seen[seen.findIndex(({ rings }) => rings > 0) - 1];

describe("the entrance of the chart on a desktop", () => {
  it("brings the line in first and the rings of the days only when it is whole", async () => {
    const { host } = mount();

    const seen = await frames(host);

    expect(seen[0].whole).toBe(false);
    expect(early(seen)).toEqual([]);
    expect(beforeRings(seen)).toEqual({ rings: 0, whole: true });
    expect(seen.at(-1)).toEqual({ rings: 3, whole: true });
  });

  it("floats no ring over a line still coming in when a phone width grows into a desktop", async () => {
    motion.level = "essential";
    const { host, show } = mount();
    await pass(SETTLED_MS);
    expect(frame(host)).toEqual({ rings: 3, whole: true });

    motion.level = "full";
    show();
    const seen = await frames(host);

    expect(early(seen)).toEqual([]);
    expect(seen.at(-1)).toEqual({ rings: 3, whole: true });
  });
});
