// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type HeatmapDay,
  SalesHeatmap,
  type SalesHeatmapProps,
} from "./sales-heatmap";

/** What the rhythm map draws over its cells and around them: the marks of the days, the labels and the tooltip. */

vi.mock("@visx/responsive", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useParentSize: () => ({
    height: 123,
    parentRef: { current: null },
    resize: () => undefined,
    width: 300,
  }),
}));

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

/** Eight weeks from a Sunday: the 1st of August is a Saturday, so it is in the first week and the 2nd in the second. */
const WEEKS = 8;
const FIRST_UNKNOWN = 50;
const DAYS: HeatmapDay[] = Array.from({ length: WEEKS * 7 }, (_, index) => ({
  date: new Date(Date.UTC(2026, 6, 26 + index)).toISOString().slice(0, 10),
  known: index < FIRST_UNKNOWN,
  level: index < FIRST_UNKNOWN && index % 3 !== 0 ? 2 : 0,
}));

const mounted: (() => void)[] = [];

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

function mount(props: Partial<SalesHeatmapProps> = {}) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (next: Partial<SalesHeatmapProps> = {}) =>
    act(() => {
      root.render(
        createElement(SalesHeatmap, {
          cell: 12,
          days: DAYS,
          focus: null,
          gap: 3,
          onRead: () => undefined,
          still: true,
          tip: null,
          today: FIRST_UNKNOWN - 1,
          ...props,
          ...next,
        })
      );
    });
  render();
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return { host, render };
}

const boxOf = (rect: Element | null | undefined) => {
  if (!rect) {
    throw new Error("no rectangle");
  }
  return ["x", "y", "width", "height"].map((name) =>
    Number(rect.getAttribute(name))
  );
};
const cellsOf = (host: HTMLElement) => [
  ...host.querySelectorAll<SVGRectElement>("rect[style*='cursor: pointer']"),
];
/** The center of a rectangle, the same for a cell and for the ring around it. */
const centerOf = (rect: Element | null | undefined) => {
  const [x = 0, y = 0, width = 0, height = 0] = boxOf(rect);
  return [x + width / 2, y + height / 2];
};
const ringOf = (host: HTMLElement, kind: "read" | "today") =>
  host.querySelector(`[data-heatmap-ring='${kind}']`);

describe("the marks over the cells", () => {
  it("lays the light cell of a day with no sale exactly on the cell of that day", () => {
    const { host } = mount();
    const cells = cellsOf(host);
    const noSale = DAYS.flatMap((day, index) =>
      day.known && day.level === 0 ? [boxOf(cells[index])] : []
    );
    const drawn = [...host.querySelectorAll("[data-heatmap-empty]")].map(
      (rect) => boxOf(rect)
    );
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn).toEqual(noSale);
  });

  it("does not draw a day still to come as a day with no sale", () => {
    const { host } = mount({
      days: DAYS.map((day) => ({ ...day, known: false, level: 0 })),
    });
    expect(cellsOf(host)).toHaveLength(DAYS.length);
    expect(host.querySelectorAll("[data-heatmap-empty]")).toHaveLength(0);
  });

  it("rings the day being read, beside the ring of today", () => {
    const { host } = mount({ focus: 10 });
    const cells = cellsOf(host);
    expect(centerOf(ringOf(host, "read"))).toEqual(centerOf(cells[10]));
    expect(centerOf(ringOf(host, "today"))).toEqual(
      centerOf(cells[FIRST_UNKNOWN - 1])
    );
  });
});

describe("the labels of the map", () => {
  it("names each month over the week of its first day", () => {
    const { host } = mount();
    const cells = cellsOf(host);
    const months = [...host.querySelectorAll("text")]
      .filter((text) => text.getAttribute("y") === "-6")
      .map((text) => [text.textContent, Number(text.getAttribute("x"))]);
    const columnOf = (date: string) =>
      Math.floor(DAYS.findIndex((day) => day.date === date) / 7);
    const left = (date: string) =>
      Number(cells[columnOf(date) * 7]?.getAttribute("x"));
    expect(months).toEqual([
      ["ago", left("2026-08-01")],
      ["set", left("2026-09-01")],
    ]);
  });

  it("writes seg, qua and sex beside the rows of Monday, Wednesday and Friday", () => {
    const { host } = mount();
    const cells = cellsOf(host);
    for (const [name, row] of [
      ["seg", 1],
      ["qua", 3],
      ["sex", 5],
    ] as const) {
      const label = [...host.querySelectorAll("text")].find(
        (text) => text.textContent === name
      );
      expect(Number(label?.getAttribute("y")), name).toBe(
        centerOf(cells[row])[1]
      );
    }
  });
});

describe("the colors of the days", () => {
  it("repaints a day whose level changed while the dates stay the same", () => {
    const { host, render } = mount();
    expect(cellsOf(host)[1]?.getAttribute("fill")).toBe("var(--heatmap-2)");
    render({
      days: DAYS.map((day, index) =>
        index === 1 ? { ...day, level: 4 } : day
      ),
    });
    expect(cellsOf(host)[1]?.getAttribute("fill")).toBe("var(--heatmap-4)");
  });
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

const panelOf = (host: HTMLElement) =>
  host.querySelector("[data-heatmap] .pointer-events-none.absolute");

const TIP = {
  note: "melhor dia",
  rows: [
    { label: "Vendas líquidas", value: "R$ 320,00" },
    { label: "Vendas", value: "4" },
  ],
  title: "05/08/2026",
};

describe("the tooltip of the day read", () => {
  it("shows the title, each label with its value and the note", async () => {
    const { host } = mount({ focus: 10, tip: TIP });
    await settled(() =>
      expect(host.querySelector("[data-heatmap-tooltip]")).not.toBeNull()
    );
    const tooltip = host.querySelector("[data-heatmap-tooltip]");
    expect(tooltip?.textContent).toContain("05/08/2026");
    expect(
      [...(tooltip?.querySelectorAll("dt") ?? [])].map((dt) => dt.textContent)
    ).toEqual(["Vendas líquidas", "Vendas"]);
    expect(
      [...(tooltip?.querySelectorAll("dd") ?? [])].map((dd) => dd.textContent)
    ).toEqual(["R$ 320,00", "4"]);
    expect(tooltip?.querySelector("p")?.textContent).toBe("melhor dia");
  });

  it("leaves no panel on the map once no day is read", async () => {
    const { host, render } = mount({ focus: 10, tip: TIP });
    await settled(() => expect(panelOf(host)).not.toBeNull());
    render({ focus: null, tip: null });
    await settled(() => expect(panelOf(host)).toBeNull());
  });
});
