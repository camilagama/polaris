// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AreaChart } from "../../charts/area-chart";
import { SeriesPointMarker } from "./series-point-marker";

/** How a point of a series looks: the disc and its ring at rest, and how it comes in while the chart reveals. */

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
  useMotionLevel: () => "none",
}));

vi.setConfig({ testTimeout: 30_000 });

// happy-dom rejects the animations cancelled on the way out
vi.spyOn(Animation.prototype, "cancel").mockImplementation(() => undefined);

const SALES = "var(--chart-line-primary)";

const mounted: (() => void)[] = [];

beforeEach(() => {
  MotionGlobalConfig.skipAnimations = false;
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

function render(element: ReturnType<typeof createElement>) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(element));
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

const number = (element: Element | undefined, name: string) =>
  Number(element?.getAttribute(name) ?? Number.NaN);

describe("the point of a period of one day, at rest", () => {
  it("is a disc of 5 px inside a ring of 2 px of the same color, 2 px apart and on the same center", () => {
    const host = render(
      createElement(AreaChart, {
        data: [{ label: "17/10", value: 740 }],
        formatValue: String,
        label: "Vendas por dia",
      })
    );
    const disc = host.querySelector(
      `[data-chart-area] circle[cx='0'][fill='${SALES}']`
    );
    const rings = [...(disc?.parentElement?.children ?? [])].filter(
      (circle) => circle !== disc
    );
    const [ring] = rings;
    const radius = number(disc ?? undefined, "r");
    const width = number(ring, "stroke-width");

    expect(rings).toHaveLength(1);
    expect(radius).toBe(5);
    expect(ring?.getAttribute("fill")).toBe("none");
    expect(ring?.getAttribute("stroke")).toBe(SALES);
    expect(width).toBe(2);
    expect(number(ring, "r") - width / 2 - radius).toBe(2);
    expect([number(ring, "cx"), number(ring, "cy")]).toEqual([
      number(disc ?? undefined, "cx"),
      number(disc ?? undefined, "cy"),
    ]);
  });
});

/** Waits outside `act`, as the animation runs on its own frames. */
async function settled(check: () => void) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
  try {
    await vi.waitFor(check, { interval: 20, timeout: 10_000 });
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
}

const point = (
  index: number,
  cx: number,
  revealDelay: number,
  enterDuration = 0.2
) =>
  createElement(SeriesPointMarker, {
    cx,
    cy: 40,
    dataKey: "drawn",
    enterDuration,
    fill: SALES,
    index,
    key: index,
    revealDelay,
    revealEpoch: 0,
  });

/** What paints the point while it comes in. */
function paint(host: HTMLElement, index: number) {
  const disc = host.querySelectorAll(`circle[fill='${SALES}']`)[index];
  const style = disc?.parentElement?.style;
  return { filter: style?.filter, opacity: style?.opacity };
}

describe("the entrance of a point", () => {
  it("is in its place from the start, blurred and unseen until the reveal reaches it, then turns sharp and full", async () => {
    // the second point is one the reveal does not reach during this test; the third comes in at once but slowly, so
    // when it is full, any short entrance that did not wait is over too
    const host = render(
      createElement(
        "svg",
        null,
        point(0, 120, 0),
        point(1, 300, 60),
        point(2, 480, 0, 0.6)
      )
    );

    expect(
      [...host.querySelectorAll("svg > g")].map((group) =>
        group.getAttribute("transform")
      )
    ).toEqual([
      "translate(120, 40)",
      "translate(300, 40)",
      "translate(480, 40)",
    ]);
    const unseen = { filter: "blur(2px)", opacity: "0" };
    const seen = { filter: "blur(0px)", opacity: "1" };
    expect(paint(host, 0)).toEqual(unseen);
    expect(paint(host, 1)).toEqual(unseen);

    await settled(() => expect(paint(host, 0)).toEqual(seen));
    await settled(() => expect(paint(host, 2)).toEqual(seen));
    expect(paint(host, 1)).toEqual(unseen);
  });
});
