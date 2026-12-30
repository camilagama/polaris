// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "../../charts/area-chart";

/**
 * The drawing of the app's area chart on a desktop, as a person sees it after the entrance: every day on the line, no
 * ring cut at the edges, the floor at the zero of the axis, and a y axis that glides to the scale of new values.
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

vi.mock("../../../lib/motion-level", () => ({ useMotionLevel: () => "full" }));

/** Longer than the entrance and than the glide of the axis. */
const SETTLED_MS = 2000;
const HALF_GLIDE_MS = 250;
const PATH_COMMAND = /[MLC][^MLCZ]*/g;
const PLOT = /^translate\(([\d.]+),([\d.]+)\)/;

const mounted: (() => void)[] = [];

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

afterEach(async () => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  // the frames left pending run out, so the next chart finds the animation loop free
  await pass(SETTLED_MS);
});

async function mount(values: readonly number[]) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const show = (next: readonly number[]) =>
    act(() => {
      root.render(
        createElement(AreaChart, {
          data: next.map((value, index) => ({ label: `d${index}`, value })),
          formatValue: String,
          label: "Vendas por dia",
          markers: "all",
        })
      );
    });
  show(values);
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await pass(SETTLED_MS);
  return { host, show };
}

const rings = (host: HTMLElement) =>
  [...host.querySelectorAll("[data-chart-mark]")].map((ring) => ({
    r: Number(ring.getAttribute("r")),
    x: Number(ring.getAttribute("cx")),
    y: Number(ring.getAttribute("cy")),
  }));

/** The labels of the y axis, from the floor up, with the height each one is written at. */
const axis = (host: HTMLElement) =>
  [...host.querySelectorAll("[data-chart-area] span.tabular-nums")].map(
    (label) => ({
      text: label.textContent,
      top: Number.parseFloat(label.parentElement?.style.top ?? ""),
    })
  );

const line = (host: HTMLElement) =>
  host.querySelector(
    "[data-chart-area] path[stroke='var(--chart-line-primary)']"
  );

/** The points a path goes through: the end of each of its commands, without the control points of the curves. */
const vertices = (path: string) =>
  (path.match(PATH_COMMAND) ?? []).map((command) =>
    command
      .slice(1)
      .split(",")
      .slice(-2)
      .map((part) => Number(part).toFixed(1))
      .join()
  );

describe("the drawing of a long period", () => {
  it("goes through every one of the 62 days it can show", async () => {
    const { host } = await mount(
      Array.from({ length: 62 }, (_, day) => (day % 7) * 10)
    );

    const days = rings(host).map(
      ({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`
    );
    expect(days).toHaveLength(62);
    expect(vertices(line(host)?.getAttribute("d") ?? "")).toEqual(days);
  });
});

describe("the drawing after the entrance", () => {
  it("cuts no ring, not even on the first day, on the last one or on the floor", async () => {
    const { host } = await mount([20, 0, 40]);
    const clip = host
      .querySelector("[data-chart-marks]")
      ?.closest("[clip-path]")
      ?.getAttribute("clip-path");
    const id = clip?.slice("url(#".length, -1);
    const window = host.querySelector(`[id="${id}"] rect`);
    expect(window).not.toBeNull();
    const [left, top, width, height] = ["x", "y", "width", "height"].map(
      (side) => Number.parseFloat(window?.getAttribute(side) ?? "")
    ) as [number, number, number, number];

    const drawn = rings(host);
    expect(drawn).toHaveLength(3);
    for (const { r, x, y } of drawn) {
      expect(x - r).toBeGreaterThanOrEqual(left);
      expect(x + r).toBeLessThanOrEqual(left + width);
      expect(y - r).toBeGreaterThanOrEqual(top);
      expect(y + r).toBeLessThanOrEqual(top + height);
    }
  });

  it("puts a day with no sale at the height of the zero of the axis", async () => {
    const { host } = await mount([0, 20, 40]);
    const plot = host.querySelector(
      "[data-chart-area] .chart-grid"
    )?.parentElement;
    const plotTop = Number(
      PLOT.exec(plot?.getAttribute("transform") ?? "")?.[2]
    );
    const [floor] = axis(host);

    expect(floor?.text).toBe("0");
    expect(plotTop + (rings(host)[0]?.y ?? Number.NaN)).toBeCloseTo(
      floor?.top ?? Number.NaN
    );
  });
});

describe("new values on a chart already on the screen", () => {
  it("glides the y axis to the new scale instead of jumping to it", async () => {
    const { host, show } = await mount([0, 20, 10]);
    const highest = () => axis(host).at(-1)?.text;
    expect(highest()).toBe("20");

    show([0, 200, 100]);
    expect(highest()).toBe("20");

    await pass(HALF_GLIDE_MS);
    expect(Number(highest())).toBeGreaterThan(20);
    expect(Number(highest())).toBeLessThan(200);

    await pass(SETTLED_MS);
    expect(highest()).toBe("200");
  });
});
