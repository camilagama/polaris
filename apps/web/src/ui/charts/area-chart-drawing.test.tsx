// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AreaChart, type AreaChartProps } from "./area-chart";

/** What the area chart draws for a single day, for a second series with unknown days and for its y axis. */

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 220,
    parentRef: { current: null },
    resize: () => undefined,
    width: 600,
  }),
}));

// finished drawing, with nothing moving
vi.mock("../../lib/motion-level", () => ({ useMotionLevel: () => "none" }));

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

// happy-dom measures no path, and the blocks only paint a dashed line once they know its length
Object.defineProperty(
  Object.getPrototypeOf(
    document.createElementNS("http://www.w3.org/2000/svg", "path")
  ),
  "getTotalLength",
  { configurable: true, value: () => 500 }
);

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
    await vi.waitFor(check);
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
}

async function mount(props: Pick<AreaChartProps, "data" | "secondary">) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(AreaChart, {
        formatValue: String,
        label: "Vendas por dia",
        ...props,
      })
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await settled(() =>
    expect(host.querySelector("[data-chart-marks]")).not.toBeNull()
  );
  return host;
}

const days = (...values: number[]) =>
  values.map((value, index) => ({ label: `${10 + index}/10`, value }));

/** Sales of four days; the cost of the third one is unknown. */
const WITH_AN_UNKNOWN_DAY = {
  data: days(10, 20, 5, 8),
  secondary: {
    data: days(4, 6, 0, 3).map((day, index) => ({
      ...day,
      value: index === 2 ? null : day.value,
    })),
    legend: "Custos",
    name: "Custos",
  },
};

const PLOT_LEFT = /^translate\(([\d.]+),/;
/** Where the plot starts: the room left for the labels of the y axis. */
const plotLeft = (host: HTMLElement) =>
  Number(
    PLOT_LEFT.exec(
      host
        .querySelector("[data-chart-area] .chart-grid")
        ?.parentElement?.getAttribute("transform") ?? ""
    )?.[1]
  );

describe("a period of one day", () => {
  it("draws the point of the day, as there is no line to draw", async () => {
    const host = await mount({ data: days(740) });
    expect(
      host.querySelectorAll("[data-chart-area] svg circle").length
    ).toBeGreaterThan(0);
  });
});

describe("a second series with an unknown day", () => {
  it("hatches the day and draws the known days on each side of it", async () => {
    const host = await mount(WITH_AN_UNKNOWN_DAY);
    expect(
      [...host.querySelectorAll("[data-chart-unknown-day]")].map((day) =>
        day.getAttribute("data-chart-unknown-day")
      )
    ).toEqual(["2"]);
    expect(
      host.querySelector("[data-chart-run]")?.getAttribute("data-chart-run")
    ).toBe("0-1");
    expect(
      host
        .querySelector("[data-chart-lone-day]")
        ?.getAttribute("data-chart-lone-day")
    ).toBe("3");
  });

  it("draws no line across the unknown day: only the runs of known days are painted", async () => {
    const host = await mount(WITH_AN_UNKNOWN_DAY);
    // every stroke the eye sees, of any color
    const painted = [
      ...host.querySelectorAll("[data-chart-area] path[stroke]"),
    ].filter((path) => path.getAttribute("stroke") !== "transparent");
    expect(
      painted.map(
        (path) =>
          path.getAttribute("data-chart-run") ?? path.getAttribute("stroke")
      )
    ).toEqual(["var(--chart-line-primary)", "0-1"]);
  });

  it("marks no cost on the unknown day when the keyboard reads it", async () => {
    const host = await mount(WITH_AN_UNKNOWN_DAY);
    const input = host.querySelector<HTMLInputElement>("input[type='range']");
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    act(() => input?.focus());
    act(() => {
      setter?.call(input, "2");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settled(() =>
      expect(
        host.querySelector("[data-chart-tooltip-row]")?.parentElement
          ?.textContent
      ).toContain("sem valor")
    );
    // the point of the sales is the only one that marks the day read
    const marked = [
      ...host.querySelectorAll("[data-chart-area] circle[r='4']"),
      ...host.querySelectorAll("[data-chart-area] circle[r='5']"),
    ];
    expect(marked.map((circle) => circle.getAttribute("fill"))).toEqual([
      "var(--chart-5)",
    ]);
  });
});

describe("the y axis with a second series", () => {
  it("leaves room for the labels of the costs when they are far above the sales", async () => {
    const alone = await mount({ data: days(5, 9) });
    const large = await mount({ data: days(5, 2_000_000) });
    const both = await mount({
      data: days(5, 9),
      secondary: {
        data: days(5, 2_000_000),
        legend: "Custos",
        name: "Custos",
      },
    });
    expect(plotLeft(large)).toBeGreaterThan(plotLeft(alone));
    expect(plotLeft(both)).toBe(plotLeft(large));
  });
});
