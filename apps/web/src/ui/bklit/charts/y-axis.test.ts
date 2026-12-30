// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AreaChart, type AreaChartProps } from "../../charts/area-chart";

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 220,
    parentRef: { current: null },
    resize: () => undefined,
    width: 600,
  }),
}));
vi.mock("../../../lib/motion-level", () => ({ useMotionLevel: () => "none" }));

vi.setConfig({ testTimeout: 20_000 });

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

const mounted: (() => void)[] = [];

afterEach(() => {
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

type Shown = Pick<AreaChartProps, "data" | "formatValue" | "yLines">;

async function mount(props: Shown) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const show = (next: Shown) =>
    act(() => {
      root.render(
        createElement(AreaChart, { label: "Vendas por dia", ...next })
      );
    });
  show(props);
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await settled(() => expect(yLabels(host).length).toBeGreaterThan(0));
  return { host, show };
}

// the dates under the drawing share the label class, but never wrap
const yLabels = (host: HTMLElement) => [
  ...host.querySelectorAll<HTMLSpanElement>(
    "[data-chart-area] span.text-chart-label:not(.whitespace-nowrap)"
  ),
];

const written = (host: HTMLElement) =>
  yLabels(host).map((value) => value.textContent);

const days = (...amounts: number[]) =>
  amounts.map((value, index) => ({ label: `${10 + index}/10`, value }));

const reais = (value: number) => `R$ ${value}`;
const hidden = () => "•••";

describe("the values of the y axis", () => {
  it("are on the screen, in the column at the left of the drawing", async () => {
    const { host } = await mount({ data: days(20, 90), formatValue: reais });
    const column = yLabels(host)[0]?.parentElement?.parentElement;
    // the margin of the plot grows to the widest amount of the data, "R$ 90"
    expect({ left: column?.style.left, width: column?.style.width }).toEqual({
      left: "0px",
      width: "52px",
    });
    for (const value of yLabels(host)) {
      expect(value.closest("[hidden]")).toBeNull();
    }
  });

  it("are as many as the chart asks for", async () => {
    const { host } = await mount({
      data: days(20, 90),
      formatValue: reais,
      yLines: 3,
    });
    expect(written(host)).toEqual(["R$ 0", "R$ 50", "R$ 100"]);
  });

  it("leave no hidden one behind once the amounts are shown again", async () => {
    const data = days(20, 90);
    const { host, show } = await mount({
      data,
      formatValue: hidden,
      yLines: 3,
    });
    // hidden amounts all read the same, and each still has to give way to its own value
    expect(written(host)).toEqual(["•••", "•••", "•••"]);
    show({ data, formatValue: reais, yLines: 3 });
    await settled(() =>
      expect(written(host)).toEqual(["R$ 0", "R$ 50", "R$ 100"])
    );
  });
});
