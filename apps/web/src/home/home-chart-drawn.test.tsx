// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { ChartBlock, NumbersTable } from "./home-chart";

/**
 * "Vendas por dia" with its drawing: each day as the keyboard control says it, what the screen reader is pointed at,
 * the values hidden, what changes with the screen open, the chart that did not open and the height of the plot.
 */

const state = vi.hoisted(() => ({ failed: false, hidden: false }));

vi.mock("../lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/hidden-values")>()),
  useHiddenValues: () => [state.hidden, () => undefined],
}));

// only "did the chunk fail" is chosen by the test; the drawing is the real one
vi.mock("@/ui/charts/on-demand", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/ui/charts/on-demand")>()),
  useChartsFailed: () => state.failed,
}));

// the chunk of the charts is imported by the first test that draws, and that takes long on a busy machine
vi.setConfig({ testTimeout: 30_000 });

// no entrance animation: happy-dom rejects the ones cancelled on the way out
vi.mock("@/lib/motion-level", () => ({ useMotionLevel: () => "none" }));

const BEST_DAY_THIRD = /Melhor dia: 03\/10/;
const TAP_A_MONTH = /Toque num mês/;
const CURRENCY = /R\$/;
const box = { height: 0 };
const observers = new Set<() => void>();

// happy-dom lays nothing out: the observed box reports 600 x 240 to the drawing
class BoxObserver {
  private readonly report: ResizeObserverCallback;
  private readonly fire: () => void;
  private target: Element | null = null;
  constructor(report: ResizeObserverCallback) {
    this.report = report;
    this.fire = () => {
      if (this.target) {
        const entry = {
          contentRect: { height: 240, left: 0, top: 0, width: 600 },
          target: this.target,
        } as ResizeObserverEntry;
        this.report([entry], this);
      }
    };
  }
  observe(target: Element) {
    this.target = target;
    observers.add(this.fire);
    this.fire();
  }
  unobserve() {
    observers.delete(this.fire);
  }
  disconnect() {
    observers.delete(this.fire);
  }
}

beforeEach(() => {
  state.failed = false;
  state.hidden = false;
  box.height = 0;
  observers.clear();
  vi.stubGlobal("ResizeObserver", BoxObserver);
  const measure = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return this.hasAttribute("data-chart-box")
        ? ({ height: box.height } as DOMRect)
        : measure.call(this);
    }
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function summaryOf(
  from: string,
  to: string,
  net: readonly string[]
): StoredPeriodSummary {
  return {
    daily: net.map((netSales, index) => ({
      date: `${from.slice(0, 8)}${String(index + 1).padStart(2, "0")}`,
      netSales,
      salesCount: netSales === "0.00" ? 0 : 1,
    })),
    period: { from, to },
  } as unknown as StoredPeriodSummary;
}

const TODAY = "2026-10-03";
const OCTOBER = summaryOf("2026-10-01", "2026-10-31", [
  "10.00",
  "20.00",
  "30.00",
]);

const month = (date: string, to: string, netSales: string) => ({
  date,
  days: Number(to.slice(8)),
  netSales,
  salesCount: 8,
  to,
  unknownDays: 0,
});

const BY_MONTH = {
  daily: [
    month("2026-07-01", "2026-07-31", "700.00"),
    month("2026-08-01", "2026-08-31", "900.00"),
    month("2026-09-01", "2026-09-30", "800.00"),
  ],
  granularity: "month",
  period: { from: "2026-07-01", to: "2026-09-30" },
} as unknown as StoredPeriodSummary;

const slider = (name = "Dia do período") =>
  screen.findByRole("slider", { name }, { timeout: 25_000 });
const image = () => screen.getByRole("img");

async function spokenAt(index: number, name?: string): Promise<string> {
  const control = await slider(name);
  fireEvent.change(control, { target: { value: String(index) } });
  return control.getAttribute("aria-valuetext") ?? "";
}

const table = () => screen.getByRole("table");
const shownAs = () =>
  table()
    .closest("[data-chart-data-table]")
    ?.getAttribute("data-chart-data-table");

describe("each day of the drawing", () => {
  it("starts on the first day of the period and names it as day and month", async () => {
    render(<ChartBlock summary={OCTOBER} today={TODAY} />);

    expect(await spokenAt(0)).toBe("01/10: R$ 10,00");
    expect((await slider()).getAttribute("max")).toBe("2");
  });

  it("is a month on the control of a period by month", async () => {
    render(<ChartBlock summary={BY_MONTH} today={TODAY} />);

    expect(await slider("Mês do período")).toBeTruthy();
  });

  it("points at the table of the numbers", async () => {
    render(<ChartBlock summary={OCTOBER} today={TODAY} />);
    await slider();

    expect(image().getAttribute("aria-details")).toBe(table().id);
  });

  it("draws a period with returns only, instead of saying there are no sales", async () => {
    const returns = summaryOf("2026-10-01", "2026-10-31", [
      "0.00",
      "-10.00",
      "0.00",
    ]);
    render(<ChartBlock summary={returns} today={TODAY} />);

    expect(await slider()).toBeTruthy();
    expect(screen.queryByText("Sem vendas no período.")).toBeNull();
  });
});

describe("the drawing with the values hidden", () => {
  it("says no amount for a day and writes no unit on the axis", async () => {
    state.hidden = true;
    render(<ChartBlock summary={OCTOBER} today={TODAY} />);

    expect(await spokenAt(1)).toBe("02/10: valor escondido");
    expect(await within(image()).findByText("01/10")).toBeTruthy();
    expect(within(image()).queryByText(CURRENCY)).toBeNull();
  });
});

describe("what changes with the screen open", () => {
  it("adds the new day when the day turns, with the figures already on the screen", async () => {
    const summary = summaryOf("2026-10-01", "2026-10-31", [
      "10.00",
      "20.00",
      "30.00",
      "0.00",
    ]);
    const view = render(<ChartBlock summary={summary} today={TODAY} />);
    expect((await slider()).getAttribute("max")).toBe("2");

    view.rerender(<ChartBlock summary={summary} today="2026-10-04" />);

    expect((await slider()).getAttribute("max")).toBe("3");
    expect(table().textContent).toContain("04/10/2026");
  });

  it("shows the sales of a new read of the same day", async () => {
    const view = render(<ChartBlock summary={OCTOBER} today={TODAY} />);
    await slider();

    view.rerender(
      <ChartBlock
        summary={summaryOf("2026-10-01", "2026-10-31", [
          "10.00",
          "20.00",
          "75.00",
        ])}
        today={TODAY}
      />
    );

    expect(await spokenAt(2)).toBe("03/10: R$ 75,00");
    expect(screen.getByText(BEST_DAY_THIRD)).toBeTruthy();
  });
});

describe("the period under the best day", () => {
  it("says the year of a period of another year", () => {
    const lastYear = summaryOf("2025-09-01", "2025-09-30", ["10.00"]);
    render(<ChartBlock summary={lastYear} today={TODAY} />);

    expect(screen.getByText("1 a 30/09/2025")).toBeTruthy();
  });
});

describe("the chart that did not open", () => {
  it("shows the table of the numbers", () => {
    state.failed = true;
    render(<ChartBlock summary={OCTOBER} today={TODAY} />);

    expect(shownAs()).toBe("visible");
  });

  it("shows no table of zeros under 'Sem vendas'", () => {
    state.failed = true;
    render(
      <ChartBlock
        summary={summaryOf("2026-10-01", "2026-10-31", ["0.00", "0.00"])}
        today={TODAY}
      />
    );

    expect(screen.getByText("Sem vendas no período.")).toBeTruthy();
    expect(shownAs()).toBe("hidden");
  });
});

describe("a period by month", () => {
  it("heads the table by month", () => {
    render(<NumbersTable grouped id="numbers" rows={[]} visible />);

    expect(
      screen.getAllByRole("columnheader").map((cell) => cell.textContent)
    ).toEqual(["Mês", "Vendas líquidas"]);
  });

  it("explains a month in the (i), not a day", async () => {
    render(<ChartBlock summary={BY_MONTH} today={TODAY} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Sobre Vendas por mês" })
    );

    expect(await screen.findByText(TAP_A_MONTH)).toBeTruthy();
  });
});

describe("the height of the plot", () => {
  // the height set on the drawing, the margins around the plot included
  const drawnHeight = () =>
    (image().firstElementChild as HTMLElement).style.height;
  const resize = (height: number) => {
    box.height = height;
    act(() => {
      for (const fire of observers) {
        fire();
      }
    });
  };

  it("is the least one in a card as tall as its content", async () => {
    render(<ChartBlock summary={OCTOBER} today={TODAY} />);
    await slider();

    expect(drawnHeight()).toBe("240px");
  });

  it("grows to the box when the card gets taller, the margins inside it", async () => {
    box.height = 340;
    render(<ChartBlock summary={OCTOBER} today={TODAY} />);
    await slider();
    expect(drawnHeight()).toBe("340px");

    resize(500);

    expect(drawnHeight()).toBe("500px");
  });
});
