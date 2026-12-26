// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHONE_QUERY } from "../lib/breakpoints";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { ResultChart } from "./result-chart";
import { addDays } from "./result-period";

/**
 * "Vendas × custos por dia" with its drawing: what the screen reader hears from the image and from each day of the
 * keyboard control, what the axis writes, and what the card shows when there is nothing to draw.
 */

const hiddenValues = vi.hoisted(() => ({ hidden: false }));

vi.mock("../lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/hidden-values")>()),
  useHiddenValues: () => [hiddenValues.hidden, () => undefined],
}));

// the chunk of the charts is imported by the first test that draws, and that takes long on a busy machine
vi.setConfig({ testTimeout: 20_000 });

const ZONE = "America/Sao_Paulo";
const NOON_OF_THE_THIRD = "2026-10-03T15:00:00.000Z";
const NO_SALES = "Sem vendas no período.";
const AMOUNT = /R\$\s?\d/;
const CURRENCY = /R\$/;

// the blocks measure their box with a ResizeObserver, and happy-dom lays nothing out
class BoxObserver {
  private readonly report: ResizeObserverCallback;
  constructor(report: ResizeObserverCallback) {
    this.report = report;
  }
  observe(target: Element) {
    const entry = {
      contentRect: { height: 240, left: 0, top: 0, width: 600 },
      target,
    } as ResizeObserverEntry;
    this.report([entry], this);
  }
  unobserve() {
    // nothing to stop
  }
  disconnect() {
    // nothing to stop
  }
}

function onPhone(phone: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: () => undefined,
    addListener: () => undefined,
    matches: phone && query === PHONE_QUERY,
    media: query,
    removeEventListener: () => undefined,
    removeListener: () => undefined,
  }));
}

interface Day {
  costs: string | null;
  netSales: string;
}

const SOLD: Day = { costs: "10.00", netSales: "50.00" };
const NOTHING: Day = { costs: "0.00", netSales: "0.00" };

function summary(
  days: readonly Day[] = [SOLD, SOLD, SOLD],
  generatedAt = NOON_OF_THE_THIRD
): StoredPeriodSummary {
  const total = (pick: (day: Day) => string) =>
    days.reduce((sum, day) => sum + Number(pick(day)), 0).toFixed(2);
  const sales = total((day) => day.netSales);
  const costs = total((day) => day.costs ?? "0");
  const unknown = days.filter((day) => day.costs === null).length;
  return {
    cards: { netSales: sales } as StoredPeriodSummary["cards"],
    chain: {
      anticipationFees: "0.00",
      cogs: costs,
      commercialSurcharges: "0.00",
      contributionMargin: sales,
      discounts: "0.00",
      estimatedOperatingResult: sales,
      grossProfit: sales,
      grossSales: sales,
      linkedExpenses: "0.00",
      netSales: sales,
      operatingExpenses: "0.00",
      processingFees: "0.00",
      returns: "0.00",
    },
    daily: days.map((day, index) => ({
      costs: day.costs,
      date: addDays("2026-10-01", index),
      netSales: day.netSales,
      operatingExpenses: "0.00",
      operatingResult:
        day.costs === null
          ? null
          : (Number(day.netSales) - Number(day.costs)).toFixed(2),
      salesCount: day.netSales === "0.00" ? 0 : 1,
    })),
    generatedAt,
    period: { from: "2026-10-01", to: "2026-10-03" },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 3,
      itemLinesWithUnknownCost: unknown,
      level: unknown > 0 ? "partial" : "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 3,
    },
  } as unknown as StoredPeriodSummary;
}

const show = (value: StoredPeriodSummary = summary()) =>
  render(<ResultChart source="server" summary={value} timezone={ZONE} />);

// the chunk of the charts is downloaded by the first chart that asks
const slider = (name = "Dia") =>
  screen.findByRole("slider", { name }, { timeout: 15_000 });
const image = () => screen.getByRole("img");
const firstDateDrawn = () => within(image()).findByText("01/10");
const spoken = async () =>
  (await slider()).getAttribute("aria-valuetext") ?? "";

beforeEach(() => {
  hiddenValues.hidden = false;
  vi.stubGlobal("ResizeObserver", BoxObserver);
  onPhone(false);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the summary the screen reader gets from the drawing", () => {
  it("says the period without the year of this year, and both totals", async () => {
    show();
    await slider();

    expect(image().getAttribute("aria-label")).toBe(
      "Vendas líquidas e custos por dia, 1 a 3 de outubro: R$ 150,00 de vendas e R$ 30,00 de custos"
    );
  });

  it("says no amount while the values are hidden, in the summary and in the best day", async () => {
    hiddenValues.hidden = true;
    show();
    await slider();

    expect(image().getAttribute("aria-label")).toBe(
      "Vendas líquidas e custos por dia, 1 a 3 de outubro: valor escondido de vendas e valor escondido de custos"
    );
    expect(screen.getByText("Melhor dia: 01/10, R$ ••••")).toBeTruthy();
  });

  it("points at the table of the numbers", async () => {
    show();
    await slider();

    const details = image().getAttribute("aria-details") ?? "";

    expect(document.getElementById(details)?.textContent).toContain(
      "Vendas e custos de cada dia do período"
    );
  });
});

describe("each day of the keyboard control", () => {
  it("speaks what the day sold", async () => {
    show();

    expect(await spoken()).toContain("Vendas R$ 50,00");
  });

  it("speaks an unknown cost as unknown, never as R$ 0,00", async () => {
    show(summary([SOLD, { costs: null, netSales: "50.00" }, SOLD]));
    const control = await slider();

    fireEvent.change(control, { target: { value: "1" } });
    const day = control.getAttribute("aria-valuetext") ?? "";

    expect(day).toContain("02/10");
    expect(day).toContain("sem custo informado");
    expect(day).not.toContain("R$ 0,00");
  });

  it("speaks no amount while the values are hidden", async () => {
    hiddenValues.hidden = true;
    show();

    const day = await spoken();

    expect(day).toContain("valor escondido");
    expect(day).not.toMatch(AMOUNT);
  });

  it("is named by month when the rows are months", async () => {
    const base = summary();
    const month = (date: string, to: string, days: number) => ({
      costs: "10.00",
      date,
      days,
      netSales: "50.00",
      operatingExpenses: "0.00",
      operatingResult: "40.00",
      salesCount: 1,
      to,
      unknownDays: 0,
    });
    show({
      ...base,
      daily: [
        month("2026-08-01", "2026-08-31", 31),
        month("2026-09-01", "2026-09-30", 30),
      ],
      granularity: "month",
      period: { from: "2026-08-01", to: "2026-09-30" },
    } as StoredPeriodSummary);

    expect(await slider("Mês")).toBeTruthy();
  });

  it("ends at the store's today, late at night as at noon", async () => {
    // 22:00 of the 2nd in São Paulo, already the 3rd in UTC
    show(summary([SOLD, SOLD, SOLD], "2026-10-03T01:00:00.000Z"));

    expect(await spoken()).toContain("02/10");
    expect(screen.queryByText("03/10/2026")).toBeNull();
  });
});

describe("the axis of the values", () => {
  it("writes the unit once, and none while the values are hidden", async () => {
    show();
    await slider();
    expect(await within(image()).findByText("R$ 60")).toBeTruthy();
    expect(within(image()).getAllByText(CURRENCY)).toHaveLength(1);
    cleanup();

    hiddenValues.hidden = true;
    show();
    await slider();
    await firstDateDrawn();

    expect(within(image()).queryByText(CURRENCY)).toBeNull();
  });

  it("leaves the lowest number out on a phone, where it would touch the first date", async () => {
    show();
    await slider();
    expect(await within(image()).findByText("0")).toBeTruthy();
    cleanup();

    onPhone(true);
    show();
    await slider();
    await firstDateDrawn();

    expect(within(image()).queryByText("0")).toBeNull();
  });
});

describe("a period with nothing to draw", () => {
  it("says there are no sales and names no line in the header", async () => {
    show(summary([NOTHING, NOTHING, NOTHING]));

    expect(
      await screen.findByText(NO_SALES, {}, { timeout: 15_000 })
    ).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("draws a period with costs and no sale, with the cost of each day", async () => {
    const onlyCosts: Day = { costs: "10.00", netSales: "0.00" };
    show(summary([onlyCosts, onlyCosts, onlyCosts]));

    expect(await spoken()).toContain("Custos R$ 10,00");
    expect(screen.queryByText(NO_SALES)).toBeNull();
  });

  it("has no table of numbers before the period starts", () => {
    show(summary([SOLD, SOLD, SOLD], "2026-09-30T15:00:00.000Z"));

    expect(screen.getByText("Este período ainda não começou.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
