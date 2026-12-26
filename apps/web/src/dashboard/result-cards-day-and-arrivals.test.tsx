// @vitest-environment happy-dom
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SparklineProps } from "@/ui/charts/sparkline";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { ResultCards, ResultCardsView } from "./result-cards";
import { addDays } from "./result-period";

/**
 * The cards of the Resultado as the person follows them: what arrives after the first paint, a day read and left, the
 * day that turns with the screen open, the period the arrow of the sales card opens and the line each card draws.
 */

// happy-dom lays nothing out, so the lines are not drawn: the stub keeps what each card asks to have drawn
vi.mock("@/ui/charts/on-demand", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/ui/charts/on-demand")>()),
  OnDemandSparkline: ({ color, values }: SparklineProps) => (
    <i data-line-color={color} data-line-values={values.join()} />
  ),
}));

afterEach(cleanup);

const ignore = () => undefined;
const OPEN_SALES = /^Ver/;

type Props = ComponentProps<typeof ResultCards>;

interface Day {
  costs: string | null;
  netSales: string;
  operatingResult: string | null;
  salesCount: number;
}

const SOLD: Day = {
  costs: "10.00",
  netSales: "50.00",
  operatingResult: "40.00",
  salesCount: 1,
};

const NOTHING: Day = {
  costs: "0.00",
  netSales: "0.00",
  operatingResult: "0.00",
  salesCount: 0,
};

function quality(unknown: number, sales: number) {
  return {
    anticipationFeesUnknown: 0,
    itemLines: sales,
    itemLinesWithUnknownCost: unknown,
    level: unknown > 0 ? "partial" : "complete",
    linkedExpenses: 0,
    missing: [],
    operatingExpenses: 0,
    processingFeesUnknown: 0,
    salesCount: sales,
  };
}

function summaryOf(
  days: readonly Day[],
  {
    from = "2026-10-01",
    to = addDays(from, days.length - 1),
    ...cards
  }: { from?: string; to?: string; operatingResult?: string } = {}
): StoredPeriodSummary {
  const salesCount = days.reduce((sum, day) => sum + day.salesCount, 0);
  const total = (pick: (day: Day) => string) =>
    days.reduce((sum, day) => sum + Number(pick(day)), 0).toFixed(2);
  return {
    cards: {
      items: salesCount,
      marginPercent: "80.00",
      netSales: total((day) => day.netSales),
      operatingResult: total((day) => day.operatingResult ?? "0"),
      salesCount,
      ticket: "50.00",
      ...cards,
    },
    chain: {} as StoredPeriodSummary["chain"],
    daily: days.map((day, index) => ({
      ...day,
      date: addDays(from, index),
      operatingExpenses: "0.00",
    })),
    generatedAt: "2026-10-25T15:00:00.000Z",
    period: { from, to },
    quality: quality(
      days.filter((day) => day.costs === null).length,
      salesCount
    ),
  } as unknown as StoredPeriodSummary;
}

const THREE = summaryOf([SOLD, SOLD, SOLD]);

// the three days before, weaker than THREE: every card that compares has a chip
const BEFORE: NonNullable<Props["comparison"]> = {
  days: [0, 1, 2].map((index) => ({
    costs: "10.00",
    date: addDays("2026-09-28", index),
    netSales: "40.00",
    operatingResult: "30.00",
    salesCount: 1,
  })),
  period: { from: "2026-09-28", to: "2026-09-30" },
};

const base: Props = {
  comparison: null,
  onOpenSales: null,
  salesComparison: null,
  summary: THREE,
  today: "2026-10-03",
};

function card(id: "result" | "sales" | "ticket" | "margin"): HTMLElement {
  const found = document.querySelector<HTMLElement>(
    `[aria-labelledby="result-kpi-${id}"]`
  );
  if (!found) {
    throw new Error(`no ${id} card`);
  }
  return found;
}

const text = (id: Parameters<typeof card>[0]) => card(id).textContent ?? "";
const chipOf = (id: Parameters<typeof card>[0]) =>
  card(id).querySelector("[data-kpi-delta]");
const slider = (id: Parameters<typeof card>[0]) =>
  within(card(id)).getByRole("slider");
const spoken = (id: Parameters<typeof card>[0]) =>
  slider(id).getAttribute("aria-valuetext");
const line = (id: Parameters<typeof card>[0]) =>
  card(id).querySelector("[data-line-values]");

describe("the chips that arrive after the figures", () => {
  it("shows the chip of the Resultado when the period before is read", () => {
    const view = render(<ResultCards {...base} />);
    expect(chipOf("result")).toBeNull();

    view.rerender(<ResultCards {...base} comparison={BEFORE} />);

    expect(chipOf("result")).not.toBeNull();
  });

  it("shows the chips of Vendas and Ticket médio when the sales before are read", () => {
    const view = render(<ResultCards {...base} />);
    expect(chipOf("sales")).toBeNull();
    expect(chipOf("ticket")).toBeNull();

    view.rerender(<ResultCards {...base} salesComparison={BEFORE} />);

    expect(chipOf("sales")).not.toBeNull();
    expect(chipOf("ticket")).not.toBeNull();
  });
});

describe("a day read on the keyboard control", () => {
  it("writes the date read on the three cards, and the amounts up to that day", () => {
    const summary = summaryOf([
      SOLD,
      { ...SOLD, netSales: "90.00", salesCount: 3 },
      SOLD,
    ]);
    render(<ResultCards {...base} summary={summary} />);

    fireEvent.change(slider("sales"), { target: { value: "1" } });

    for (const id of ["result", "sales", "ticket"] as const) {
      expect(card(id).querySelector("[data-kpi-date]")?.textContent).toBe(
        "Até 02/10"
      );
    }
    expect(spoken("result")).toBe("Até 02/10: R$ 80,00");
    expect(spoken("sales")).toBe("Até 02/10: R$ 140,00");
    expect(spoken("ticket")).toBe("Até 02/10: R$ 35,00");
  });

  it("goes back to the period when the focus leaves the control", () => {
    render(<ResultCards {...base} />);
    fireEvent.change(slider("sales"), { target: { value: "0" } });

    fireEvent.blur(slider("sales"));

    expect(spoken("sales")).toBe("Até 03/10: R$ 150,00");
    expect(card("sales").querySelector("[data-kpi-date]")).toBeNull();
  });

  it("says why the Resultado has no amount on a day with no cost", () => {
    const summary = summaryOf([
      SOLD,
      { ...SOLD, costs: null, operatingResult: null },
      SOLD,
    ]);
    render(<ResultCards {...base} summary={summary} />);

    fireEvent.change(slider("sales"), { target: { value: "1" } });

    expect(text("result")).toContain("sem custo neste dia");
  });
});

describe("the day that turns with the screen open", () => {
  it("reads up to the new today with the figures already on the screen", () => {
    const summary = summaryOf([SOLD, SOLD, SOLD, NOTHING], {
      to: "2026-10-31",
    });
    const view = render(<ResultCards {...base} summary={summary} />);
    expect(spoken("sales")).toBe("Até 03/10: R$ 150,00");

    view.rerender(
      <ResultCards {...base} summary={summary} today="2026-10-04" />
    );

    expect(spoken("sales")).toBe("Até 04/10: R$ 150,00");
  });
});

describe("the period the arrow of the sales card opens", () => {
  function open(summary: StoredPeriodSummary, today: string) {
    const onOpenSales = vi.fn();
    render(
      <ResultCards
        {...base}
        onOpenSales={onOpenSales}
        summary={summary}
        today={today}
      />
    );
    fireEvent.click(
      within(card("sales")).getByRole("button", { name: OPEN_SALES })
    );
    return onOpenSales;
  }

  it("ends on the last day of a period that is over, not on today", () => {
    const september = summaryOf([SOLD, SOLD, SOLD], {
      from: "2026-09-28",
    });

    expect(open(september, "2026-10-25")).toHaveBeenCalledWith({
      from: "2026-09-28",
      to: "2026-09-30",
    });
  });

  it("is there on the first day of a period, with the sales of today", () => {
    const summary = summaryOf([SOLD], { to: "2026-10-31" });

    expect(open(summary, "2026-10-01")).toHaveBeenCalledWith({
      from: "2026-10-01",
      to: "2026-10-01",
    });
  });
});

describe("the sign of an estimate that is not whole", () => {
  it("stays on the Resultado and the Margem of a copy with no days, with a cost unknown", () => {
    const { daily: _daily, ...copy } = THREE;
    render(
      <ResultCards
        {...base}
        summary={{ ...copy, quality: quality(1, 3) } as StoredPeriodSummary}
      />
    );

    expect(text("result")).toContain("Incompleta");
    expect(text("margin")).toContain("Incompleta");
  });
});

describe("the line each card draws", () => {
  const LOSS: Day = {
    ...SOLD,
    costs: "80.00",
    operatingResult: "-30.00",
  };

  it("draws the Ticket médio with the ticket up to each day, not with the sales", () => {
    const summary = summaryOf([
      SOLD,
      { ...SOLD, netSales: "90.00", salesCount: 3 },
      SOLD,
    ]);
    render(<ResultCards {...base} summary={summary} />);

    expect(line("sales")?.getAttribute("data-line-values")).toBe("50,140,190");
    expect(line("ticket")?.getAttribute("data-line-values")).toBe("50,35,38");
  });

  it("is red for a loss up to today and stays red while an earlier day in profit is read", () => {
    const summary = summaryOf([SOLD, LOSS, LOSS]);
    const view = render(
      <ResultCardsView
        {...base}
        index={null}
        onIndex={ignore}
        summary={summary}
      />
    );
    expect(line("result")?.getAttribute("data-line-color")).toBe(
      "var(--destructive)"
    );

    view.rerender(
      <ResultCardsView {...base} index={0} onIndex={ignore} summary={summary} />
    );

    expect(line("result")?.getAttribute("data-line-color")).toBe(
      "var(--destructive)"
    );
  });
});
