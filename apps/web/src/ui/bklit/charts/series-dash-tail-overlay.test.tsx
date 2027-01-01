// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "../../charts/area-chart";

/**
 * From where the costs of the area chart are dashed: from the first day, also on the shortest period that has a line,
 * two days.
 */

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

vi.setConfig({ testTimeout: 30_000 });

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

// happy-dom measures no path, and the blocks only paint a dashed line once they know its length
const LENGTH = 500;
Object.defineProperty(
  Object.getPrototypeOf(
    document.createElementNS("http://www.w3.org/2000/svg", "path")
  ),
  "getTotalLength",
  { configurable: true, value: () => LENGTH }
);

const COSTS = "var(--chart-3)";
const DASHES = "5,4";

const mounted: (() => void)[] = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

const days = (...values: number[]) =>
  values.map((value, index) => ({ label: `${17 + index}/10`, value }));

const costLines = (host: HTMLElement) => [
  ...host.querySelectorAll(`[data-chart-area] path[stroke='${COSTS}']`),
];

/** Sales and costs of two days; the costs go from zero, on the floor of the drawing, to above the sales. */
async function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(AreaChart, {
        formatValue: String,
        label: "Vendas por dia",
        data: days(120, 340),
        secondary: { data: days(0, 400), legend: "Custos", name: "Custos" },
      })
    );
  });
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  // the blocks set their state on their own timers
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
  try {
    await vi.waitFor(() => expect(costLines(host)).not.toHaveLength(0));
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
  return host;
}

/** The dashed line, its first and last points and the window that shows it, in the coordinates of the drawing. */
function dashedCosts(host: HTMLElement) {
  const line = costLines(host).find(
    (path) => path.getAttribute("stroke-dasharray") === DASHES
  );
  const numbers = (line?.getAttribute("d")?.match(/-?\d+(\.\d+)?/g) ?? []).map(
    Number
  );
  const id = line?.getAttribute("clip-path")?.slice("url(#".length, -1);
  const clip = host.querySelector(`[id="${id}"] rect`);
  const read = (name: string) => Number(clip?.getAttribute(name));
  return {
    line,
    first: { x: numbers.at(0) ?? Number.NaN, y: numbers.at(1) ?? Number.NaN },
    last: { x: numbers.at(-2) ?? Number.NaN, y: numbers.at(-1) ?? Number.NaN },
    window: {
      bottom: read("y") + read("height"),
      left: read("x"),
      right: read("x") + read("width"),
      top: read("y"),
    },
  };
}

describe("the costs of a period of two days", () => {
  it("are a dashed line seen from one day to the other", async () => {
    const host = await mount();

    const { line, first, last, window } = dashedCosts(host);
    expect(line).toBeDefined();
    expect(last.x).toBeGreaterThan(first.x);
    for (const point of [first, last]) {
      expect(window.left).toBeLessThan(point.x);
      expect(window.right).toBeGreaterThan(point.x);
      expect(window.top).toBeLessThan(point.y);
      expect(window.bottom).toBeGreaterThan(point.y);
    }
  });

  it("are dashed from the first day, with nothing solid before the dashes", async () => {
    const host = await mount();

    const { line } = dashedCosts(host);
    expect(line).toBeDefined();
    const beneath = costLines(host).filter((path) => path !== line);
    for (const path of beneath) {
      // the first number is the stretch painted solid from the start of the line
      expect(
        Number.parseFloat(path.getAttribute("stroke-dasharray") ?? "")
      ).toBe(0);
    }
  });
});
