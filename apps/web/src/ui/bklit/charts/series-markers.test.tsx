// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreaChart, type AreaChartProps } from "../../charts/area-chart";

/** The point of a period of one day, which has no line: where it is drawn and how it looks at rest and when read. */

const motionLevel = vi.hoisted(() => ({ current: "none" }));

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
  useMotionLevel: () => motionLevel.current,
}));

vi.setConfig({ testTimeout: 30_000 });

const mounted: (() => void)[] = [];

beforeEach(() => {
  motionLevel.current = "none";
  // happy-dom rejects the animations cancelled on the way out: they finish at once
  MotionGlobalConfig.skipAnimations = true;
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

/** Waits outside `act`, as the blocks set their state on their own timers. */
async function settled(check: () => void) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
  try {
    await vi.waitFor(check, { interval: 20, timeout: 10_000 });
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
}

type Period = Pick<AreaChartProps, "data" | "secondary">;

const ONE_DAY: Period = { data: [{ label: "17/10", value: 740 }] };
/** The costs are far above the sales, so the point of the sales sits low. */
const ONE_DAY_OF_HIGH_COSTS: Period = {
  data: [{ label: "18/10", value: 100 }],
  secondary: {
    data: [{ label: "18/10", value: 400 }],
    legend: "Custos",
    name: "Custos",
  },
};

function mount(period: Period) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const show = (next: Period) =>
    act(() => {
      root.render(
        createElement(AreaChart, {
          formatValue: String,
          label: "Vendas por dia",
          ...next,
        })
      );
    });
  show(period);
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return { host, show };
}

const loaded = (host: HTMLElement) =>
  settled(() =>
    expect(host.querySelector("[data-chart-marks]")).not.toBeNull()
  );

const SALES = "var(--chart-line-primary)";

/** The points the series of the sales draws (not the dot of the reading), from the bottom of the stack to the top. */
const points = (host: HTMLElement) => [
  ...host.querySelectorAll(`[data-chart-area] circle[cx='0'][fill='${SALES}']`),
];

const PLACE = /translate\(([\d.]+), ([\d.]+)\)/;
function placeOf(point: Element | undefined) {
  const transform = point
    ?.closest("g[transform^='translate(']")
    ?.getAttribute("transform");
  const found = PLACE.exec(transform ?? "");
  return found ? [Number(found[1]), Number(found[2])] : null;
}

const sizeOf = (point: Element | undefined) =>
  Number(
    /scale\(([\d.]+)\)/.exec(
      point?.parentElement?.getAttribute("transform") ?? ""
    )?.[1] ?? 1
  );

function isFaded(point: Element | undefined) {
  for (let node = point; node; node = node.parentElement ?? undefined) {
    const style = node.getAttribute("style") ?? "";
    const opacity =
      node.getAttribute("opacity") ??
      /(?:^|;\s*)opacity:\s*([\d.]+)/.exec(style)?.[1];
    if (opacity !== undefined && Number(opacity) < 1) {
      return true;
    }
    if (/blur\((?!0px)/.test(style)) {
      return true;
    }
  }
  return false;
}

/** Reads the day with the keyboard and gives the place where the chart marks it. */
async function readDay(host: HTMLElement) {
  const input = host.querySelector<HTMLInputElement>("input[type='range']");
  let dots: Element[] = [];
  await settled(() => {
    // the chart ignores a reading asked for before its entrance ends
    input?.blur();
    input?.focus();
    dots = [
      ...host.querySelectorAll(
        `[data-chart-area] circle[r='5'][fill='${SALES}']:not([cx='0'])`
      ),
    ];
    expect(dots).toHaveLength(1);
  });
  return [Number(dots[0]?.getAttribute("cx")), Number(dots[0]?.getAttribute("cy"))];
}

describe("the point of a period of one day", () => {
  it("sits where the chart marks the day when it is read", async () => {
    const { host } = mount(ONE_DAY);
    await loaded(host);
    const atRest = placeOf(points(host)[0]);

    expect(atRest).toEqual(await readDay(host));
  });

  it("moves with the day when the period changes", async () => {
    const { host, show } = mount(ONE_DAY);
    await loaded(host);
    const before = placeOf(points(host)[0]);

    show(ONE_DAY_OF_HIGH_COSTS);
    const marked = await readDay(host);

    expect(marked).not.toEqual(before);
    await settled(() => expect(placeOf(points(host)[0])).toEqual(marked));
  });

  it("is sharp and in full ink at rest", async () => {
    const { host } = mount(ONE_DAY);
    await loaded(host);

    expect(points(host)).toHaveLength(1);
    expect(isFaded(points(host)[0])).toBe(false);
  });

  it("grows, in full ink, when the day is read", async () => {
    const { host } = mount(ONE_DAY);
    await loaded(host);
    expect(sizeOf(points(host)[0])).toBe(1);

    await readDay(host);

    const top = points(host).at(-1);
    expect(sizeOf(top)).toBeGreaterThan(1);
    expect(isFaded(top)).toBe(false);
  });

  it("grows when the day is read on a computer too, after the entrance", async () => {
    motionLevel.current = "full";
    const { host } = mount(ONE_DAY);
    // it fades in: the entrance is still running
    expect(isFaded(points(host)[0])).toBe(true);
    expect(sizeOf(points(host)[0])).toBe(1);

    await readDay(host);

    await settled(() => expect(sizeOf(points(host).at(-1))).toBeGreaterThan(1));
  });

  it.each([
    ["on a phone", "essential"],
    ["with reduced motion", "none"],
  ])("is there finished from the first frame %s, with no fade in", (_, level) => {
    motionLevel.current = level;
    const { host } = mount(ONE_DAY);

    expect(points(host)).toHaveLength(1);
    expect(isFaded(points(host)[0])).toBe(false);
  });
});
