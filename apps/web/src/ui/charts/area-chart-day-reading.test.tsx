// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AreaChart, type AreaChartProps } from "./area-chart";

/**
 * The day in focus of the area chart as a person reads it: the arrows, the tooltip and the reading line, before and
 * after the keyboard focus, the pointer and new data.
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

// finished drawing, with nothing moving: the tooltip is where it goes at once
vi.mock("../../lib/motion-level", () => ({ useMotionLevel: () => "none" }));

// happy-dom rejects the animations cancelled on the way out: they finish at once
MotionGlobalConfig.skipAnimations = true;

const DATA = [
  { label: "17/10", value: 120 },
  { label: "18/10", value: 340 },
  { label: "19/10", value: 90 },
];
const NEWER = [
  { label: "17/10", value: 121 },
  { label: "18/10", value: 341 },
  { label: "19/10", value: 91 },
];
const money = (value: number) => `R$ ${value}`;
const note = (index: number) => `nota ${index}`;
const AMOUNT_SPACE = /\s+/g;

const mounted: (() => void)[] = [];

/** Waits outside `act`, as the blocks set their state on their own timers. */
async function settled(check: () => void) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
  try {
    await vi.waitFor(check);
  } finally {
    Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  }
}

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

async function mount(props: Partial<AreaChartProps> = {}) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (next: Partial<AreaChartProps> = {}) =>
    act(() => {
      root.render(
        createElement(AreaChart, {
          data: DATA,
          formatValue: money,
          label: "Vendas por dia",
          readingNote: note,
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
  // the rings of the days are drawn once the blocks finished loading: from then on the tooltip can show
  await settled(() =>
    expect(host.querySelector("[data-chart-marks]")).not.toBeNull()
  );
  return { host, render };
}

const clean = (text: string | null | undefined) =>
  (text ?? "").replaceAll(AMOUNT_SPACE, " ").trim();

const range = (host: HTMLElement) => {
  const input = host.querySelector<HTMLInputElement>("input[type='range']");
  if (!input) {
    throw new Error("no keyboard control");
  }
  return input;
};
const spoken = (host: HTMLElement) =>
  range(host).getAttribute("aria-valuetext");
const reading = (host: HTMLElement) => {
  const line = host.querySelector("[data-chart-reading]");
  return line ? clean(line.textContent) : null;
};
/** The tooltip of the block: its lines and its note, empty when there is none on the screen. */
const tooltip = (host: HTMLElement) =>
  [...host.querySelectorAll("[data-chart-tooltip-row]")].map((row) =>
    clean(row.parentElement?.textContent)
  )[0] ?? "";

const focus = (host: HTMLElement) => act(() => range(host).focus());
const blur = (host: HTMLElement) => act(() => range(host).blur());
function walk(host: HTMLElement, index: number) {
  const input = range(host);
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  act(() => {
    setter?.call(input, String(index));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const point = (host: HTMLElement) =>
  act(() => {
    range(host).parentElement?.dispatchEvent(
      new PointerEvent("pointermove", { bubbles: true })
    );
  });

describe("the tooltip follows the arrows", () => {
  it("shows the value and the note of the day the keyboard is on, not of the first or the last one", async () => {
    const { host } = await mount();
    focus(host);
    await settled(() => expect(tooltip(host)).toBe("VendasR$ 90nota 2"));
    walk(host, 1);
    await settled(() => expect(tooltip(host)).toBe("VendasR$ 340nota 1"));
    walk(host, 0);
    await settled(() => expect(tooltip(host)).toBe("VendasR$ 120nota 0"));
  });

  it("is not on the screen before anyone points or focuses the chart", async () => {
    const { host } = await mount();
    expect(tooltip(host)).toBe("");
  });

  it("goes to the new last day when the numbers change under the focus", async () => {
    const { host, render } = await mount();
    focus(host);
    walk(host, 0);
    render({ data: NEWER });
    await settled(() => expect(tooltip(host)).toBe("VendasR$ 91nota 2"));
  });

  it("does not show up when the numbers change with the chart not focused", async () => {
    const { host, render } = await mount();
    render({ data: NEWER });
    expect(tooltip(host)).toBe("");
  });
});

describe("the reading line at rest", () => {
  it("reads the last day again once the keyboard leaves the chart", async () => {
    const { host } = await mount();
    focus(host);
    walk(host, 0);
    expect(reading(host)).toBe("17/10 R$ 120 · nota 0");
    blur(host);
    expect(reading(host)).toBe("19/10 R$ 90 · nota 2");
    expect(spoken(host)).toBe("19/10: R$ 90, nota 2");
  });

  it("reads the last day of new numbers, not the position the keyboard was on", async () => {
    const { host, render } = await mount();
    focus(host);
    walk(host, 0);
    render({ data: NEWER });
    expect(reading(host)).toBe("19/10 R$ 91 · nota 2");
    expect(range(host).value).toBe("2");
  });

  it("follows a cost that changes while the sales stay the same", async () => {
    const costs = (value: number) => ({
      data: DATA.map((day) => ({ label: day.label, value })),
      legend: "Custos",
      name: "Custos",
    });
    const { host, render } = await mount({ secondary: costs(10) });
    expect(reading(host)).toBe("19/10 · Vendas R$ 90 · Custos R$ 10 · nota 2");
    render({ secondary: costs(70) });
    expect(reading(host)).toBe("19/10 · Vendas R$ 90 · Custos R$ 70 · nota 2");
  });
});

describe("a chart with no reading line at rest (readingAtRest false)", () => {
  it("reads the day over the drawing once the arrows move, with no tooltip on top of it", async () => {
    const { host } = await mount({ readingAtRest: false });
    expect(reading(host)).toBeNull();
    focus(host);
    walk(host, 1);
    expect(reading(host)).toBe("18/10 R$ 340 · nota 1");
    expect(tooltip(host)).toBe("");
  });

  it("gives the drawing back to the pointer: the line over it goes away", async () => {
    const { host } = await mount({ readingAtRest: false });
    focus(host);
    walk(host, 1);
    point(host);
    expect(reading(host)).toBeNull();
  });

  it("reads over the drawing again when the arrows move after the pointer", async () => {
    const { host } = await mount({ readingAtRest: false });
    focus(host);
    point(host);
    walk(host, 0);
    expect(reading(host)).toBe("17/10 R$ 120 · nota 0");
  });

  it("takes the line away when the keyboard leaves", async () => {
    const { host } = await mount({ readingAtRest: false });
    focus(host);
    walk(host, 1);
    blur(host);
    expect(reading(host)).toBeNull();
  });
});

describe("what the caller asks of the second series and of the keyboard control", () => {
  it("writes no legend of its own when the screen writes it in the header of the block", async () => {
    const secondary = { data: DATA, legend: "Custos", name: "Custos" };
    const { host } = await mount({
      secondary: { ...secondary, legendInHeader: true },
    });
    expect(host.querySelector("[data-chart-legend]")).toBeNull();
    expect(reading(host)).toContain("Custos R$ 90");
  });

  it("speaks the spoken note of the day, not the note written on the screen", async () => {
    const { host } = await mount({
      readingNote: () => "inclui R$ ••••",
      spokenNote: () => "inclui valor escondido",
    });
    expect(spoken(host)).toBe("19/10: R$ 90, inclui valor escondido");
    expect(reading(host)).toContain("inclui");
    expect(reading(host)).not.toContain("escondido");
  });
});
