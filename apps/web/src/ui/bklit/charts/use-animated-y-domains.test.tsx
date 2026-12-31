// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "../../charts/area-chart";

/**
 * The scale of the y axis when the values of a chart already on the screen change: the labels a person reads have to
 * be the ones of the new values, with motion or without it.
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

const motion = vi.hoisted(() => ({
  level: "full" as "essential" | "full" | "none",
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

vi.mock("../../../lib/motion-level", () => ({
  useMotionLevel: () => motion.level,
}));

/** Longer than the entrance and than the glide of the axis. */
const SETTLED_MS = 2000;
/** Well inside the entrance of the chart, which takes more than a second. */
const EARLY_MS = 100;
const FRAME_MS = 16;
const HALF_GLIDE_MS = 250;

vi.setConfig({ testTimeout: 20_000 });

const mounted: (() => void)[] = [];

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

afterEach(async () => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
  motion.level = "full";
  // the frames left pending run out, so the next chart finds the animation loop free
  await pass(SETTLED_MS);
});

async function mount(values: readonly number[], settleMs = SETTLED_MS) {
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
        })
      );
    });
  show(values);
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await pass(settleMs);
  const labels = () =>
    [...host.querySelectorAll("[data-chart-area] span.tabular-nums")].map(
      (label) => ({
        text: label.textContent,
        top: Number.parseFloat(label.parentElement?.style.top ?? ""),
      })
    );
  /** The value written on the highest line of the y axis. */
  const highest = () => labels().at(-1)?.text;
  /** How many pixels a unit takes, by the places of the labels: the scale itself, whatever values the axis writes. */
  const pixelsPerUnit = () => {
    const all = labels();
    const [floor] = all;
    const top = all.at(-1);
    return (
      ((floor?.top ?? Number.NaN) - (top?.top ?? Number.NaN)) /
      Number(top?.text)
    );
  };
  return { highest, pixelsPerUnit, show };
}

describe("a chart that does not move (a phone, reduced motion)", () => {
  it("writes the scale of the new values, higher or lower", async () => {
    motion.level = "essential";
    const { highest, show } = await mount([0, 20, 10]);
    expect(highest()).toBe("20");

    show([0, 200, 100]);
    await pass(SETTLED_MS);
    expect(highest()).toBe("200");

    show([0, 40, 10]);
    await pass(SETTLED_MS);
    expect(highest()).toBe("40");
  });
});

describe("new values while the chart is still coming in", () => {
  it("writes their scale at once, without waiting for the entrance to end", async () => {
    const { highest, show } = await mount([0, 20, 10], EARLY_MS);
    expect(highest()).toBe("20");

    show([0, 200, 100]);
    await pass(EARLY_MS);

    expect(highest()).toBe("200");
  });
});

describe("values that change again while the axis glides", () => {
  it("only zooms out to the last scale, without going back to the one in between", async () => {
    const { highest, pixelsPerUnit, show } = await mount([0, 20, 10]);
    const scales: number[] = [];
    const watch = async (ms: number) => {
      for (let passed = 0; passed < ms; passed += FRAME_MS) {
        await pass(FRAME_MS);
        scales.push(pixelsPerUnit());
      }
    };

    const before = pixelsPerUnit();
    show([0, 200, 100]);
    await watch(HALF_GLIDE_MS);
    // still on the way to a scale ten times smaller
    expect(pixelsPerUnit()).toBeLessThan(before);
    expect(pixelsPerUnit()).toBeGreaterThan(before / 9);
    show([0, 2000, 1000]);
    await watch(SETTLED_MS);

    expect(scales).toEqual([...scales].sort((a, b) => b - a));
    expect(highest()).toBe("2000");
  });
});
