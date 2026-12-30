// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "../../charts/area-chart";

/**
 * The dates under the area chart as a person sees them: where each one sits and which ones stay readable while a day is
 * being read under the date pill.
 */

const box = vi.hoisted(() => ({ width: 600 }));

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 220,
    parentRef: { current: null },
    resize: () => undefined,
    width: box.width,
  }),
}));
vi.mock("../../../lib/motion-level", () => ({ useMotionLevel: () => "none" }));

vi.setConfig({ testTimeout: 20_000 });

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

/** The margins of the sides of the plot, while the labels of the y axis fit in the left one. */
const LEFT = 44;
const SIDES = LEFT + 20;
/** A day as the axis writes it: `01/10`. */
const DATE = /^\d{2}\/\d{2}$/;

const mounted: (() => void)[] = [];

afterEach(() => {
  box.width = 600;
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

/** Waits outside `act`, as the blocks set their state on their own timers. */
async function settled(check: () => void) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
  try {
    await vi.waitFor(check, { timeout: 5000 });
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
}

/** A chart of `count` days starting on `01/10`, the plot `plot` pixels wide, with a ring on every day. */
async function mount(count: number, plot: number) {
  box.width = plot + SIDES;
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(AreaChart, {
        data: Array.from({ length: count }, (_, index) => ({
          label: `${String(index + 1).padStart(2, "0")}/10`,
          value: 100 + index,
        })),
        formatValue: String,
        label: "Vendas por dia",
        markers: "all",
      })
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await settled(() => {
    expect(host.querySelector("[data-chart-marks]")).not.toBeNull();
    expect(dates(host).length).toBeGreaterThan(0);
  });
  return host;
}

/** Every text of the chart area that is a date, apart from the strip of days inside the date pill. */
const dates = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLElement>("[data-chart-area] *")].filter(
    (node) =>
      node.children.length === 0 &&
      DATE.test(node.textContent ?? "") &&
      !node.closest("[data-ticker-item]")
  );

/** How strongly each date is painted, from 0 (gone) to 1. */
const shown = (host: HTMLElement) =>
  Object.fromEntries(
    dates(host).map((date) => [date.textContent, Number(date.style.opacity)])
  );

/** Reads the day `index` with the keyboard and waits for the tooltip of that day. */
async function read(host: HTMLElement, index: number) {
  const input = host.querySelector<HTMLInputElement>("input[type='range']");
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  act(() => input?.focus());
  act(() => {
    setter?.call(input, String(index));
    input?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settled(() =>
    expect(host.querySelector("[data-chart-tooltip-row]")).not.toBeNull()
  );
}

describe("the dates of the x axis at rest", () => {
  it("are all painted in full", async () => {
    const host = await mount(7, 360);
    expect(Object.values(shown(host))).toEqual(dates(host).map(() => 1));
  });

  it("sit each under the ring of its own day", async () => {
    const host = await mount(5, 400);
    const rings = [
      ...host.querySelectorAll("[data-chart-marks] circle"),
    ].map((ring) => LEFT + Number(ring.getAttribute("cx")));
    expect(
      dates(host).map((date) => Number.parseFloat(date.parentElement?.style.left ?? ""))
    ).toEqual(rings);
  });

  it("writes the date of a period of one day", async () => {
    const host = await mount(1, 400);
    expect(dates(host).map((date) => date.textContent)).toEqual(["01/10"]);
  });

  // room for five dates, one every 55 px; the axis may write one more or one less to space them evenly
  it.each([
    [8, ["01/10", "03/10", "06/10", "08/10"]],
    [12, ["01/10", "04/10", "07/10", "10/10", "12/10"]],
  ])(
    "spaces a few dates evenly over a period of %i days, first and last included",
    async (count, written) => {
      const host = await mount(count, 280);
      expect(dates(host).map((date) => date.textContent)).toEqual(written);
    }
  );
});

describe("the dates while a day is read", () => {
  it("hides only the date of that day, under the date pill, when the days are far apart", async () => {
    // 4 days on 270 px: 90 px between a date and the next
    const host = await mount(4, 270);
    await read(host, 2);
    await settled(() =>
      expect(shown(host)).toEqual({
        "01/10": 1,
        "02/10": 1,
        "03/10": 0,
        "04/10": 1,
      })
    );
  });

  it("dims a date just beyond the pill instead of leaving it in full or taking it away", async () => {
    // 3 days on 120 px: 60 px between a date and the next, past the 50 of the pill and short of the 70 of the fade
    const host = await mount(3, 120);
    await read(host, 0);
    await settled(() =>
      expect(shown(host)).toEqual({ "01/10": 0, "02/10": 0.5, "03/10": 1 })
    );
  });

  it("hides the date of a neighbour day when it would be under the pill", async () => {
    // 30 days on 580 px: 20 px between days, so the day after a written date is right beside it
    const host = await mount(30, 580);
    const written = Object.keys(shown(host))[1] as string;
    // the dates are `01/10` onwards, so the number of a date is the index of the day after it
    await read(host, Number.parseInt(written, 10));
    await settled(() => expect(shown(host)[written]).toBe(0));
  });
});
