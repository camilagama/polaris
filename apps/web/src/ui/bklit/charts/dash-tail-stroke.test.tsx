// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "../../charts/area-chart";

/**
 * What a person sees of the dashed costs: the stretch of the line left inside its clip window, the days it goes
 * through and nothing solid painted beneath the dashes.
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

const SALES = "var(--chart-sales)";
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

const dashedLine = (host: HTMLElement) =>
  costLines(host).find(
    (path) => path.getAttribute("stroke-dasharray") === DASHES
  );

/** The costs touch zero on the first and the last day and pass the sales between them: a day of loss. */
async function mount() {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      createElement(AreaChart, {
        color: SALES,
        data: days(120, 340, 90),
        formatValue: String,
        label: "Vendas por dia",
        secondary: { data: days(0, 400, 0), legend: "Custos", name: "Custos" },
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

/** The points and control points of a drawn line, which a monotone curve never leaves. */
function pointsOf(path: Element | null | undefined) {
  const numbers = (path?.getAttribute("d")?.match(/-?\d+(\.\d+)?/g) ?? []).map(
    Number
  );
  const xs = numbers.filter((_, index) => index % 2 === 0);
  const ys = numbers.filter((_, index) => index % 2 === 1);
  return {
    bottom: Math.max(...ys),
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
  };
}

describe("the dashed costs", () => {
  it("go from the first day to the last, as the sales do", async () => {
    const host = await mount();

    const sales = pointsOf(
      host.querySelector(`[data-chart-area] path[stroke='${SALES}']`)
    );
    const costs = pointsOf(dashedLine(host));
    expect(sales.right).toBeGreaterThan(sales.left);
    expect([costs.left, costs.right]).toEqual([sales.left, sales.right]);
  });

  it("are seen whole, with their thickness, also on the days at zero", async () => {
    const host = await mount();

    const line = dashedLine(host);
    const id = line?.getAttribute("clip-path")?.slice("url(#".length, -1);
    const clip = host.querySelector(`[id="${id}"] rect`);
    const read = (name: string) => Number(clip?.getAttribute(name));
    const half = Number(line?.getAttribute("stroke-width")) / 2;
    const drawn = pointsOf(line);

    expect(half).toBeGreaterThan(0);
    expect(read("x")).toBeLessThanOrEqual(drawn.left - half);
    expect(read("y")).toBeLessThanOrEqual(drawn.top - half);
    expect(read("x") + read("width")).toBeGreaterThanOrEqual(
      drawn.right + half
    );
    expect(read("y") + read("height")).toBeGreaterThanOrEqual(
      drawn.bottom + half
    );
  });

  it("have no solid line painted under their dashes", async () => {
    const host = await mount();

    const beneath = costLines(host).filter((path) => path !== dashedLine(host));
    for (const path of beneath) {
      // a first dash of zero and a gap as long as the line leave nothing painted along it
      const [dash, gap] = (path.getAttribute("stroke-dasharray") ?? "")
        .split(" ")
        .map(Number);
      expect(dash).toBe(0);
      expect(gap).toBeGreaterThanOrEqual(LENGTH);
    }
    expect(dashedLine(host)).toBeDefined();
  });
});
