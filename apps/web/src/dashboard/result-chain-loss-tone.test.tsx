import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { ResultChain } from "./result-chain";

/**
 * "Como chegamos a este resultado" when the month closes in a loss: a subtotal or the result with a negative amount
 * reads in the destructive tone, so a loss does not look like profit. A positive subtotal and a line (even a line with
 * a minus sign) keep the ordinary tone: red is for what the month ended with, not for each amount that was taken out.
 */

type Chain = StoredPeriodSummary["chain"];

const PROFIT: Chain = {
  anticipationFees: "0.00",
  cogs: "400.00",
  commercialSurcharges: "0.00",
  contributionMargin: "850.00",
  discounts: "50.00",
  estimatedOperatingResult: "700.00",
  grossProfit: "850.00",
  grossSales: "1350.00",
  linkedExpenses: "0.00",
  netSales: "1250.00",
  operatingExpenses: "150.00",
  processingFees: "0.00",
  returns: "50.00",
};

// the same month with the goods costing more than the sales and the expenses on top
const LOSS: Chain = {
  ...PROFIT,
  cogs: "1450.00",
  contributionMargin: "-200.00",
  estimatedOperatingResult: "-350.00",
  grossProfit: "-200.00",
};

function summaryOf(chain: Chain): StoredPeriodSummary {
  return {
    cards: {} as StoredPeriodSummary["cards"],
    chain,
    daily: [],
    generatedAt: "2026-10-25T15:00:00.000Z",
    period: { from: "2026-10-01", to: "2026-10-31" },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 25,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 25,
    },
  } as unknown as StoredPeriodSummary;
}

const VALUE_CELL = /<td[^>]*class="([^"]*)"/;

/** The classes of the cell with the value of the row named `label` (the name without its sign). */
function valueTone(chain: Chain, label: string): string {
  const markup = renderToStaticMarkup(
    <ResultChain canCreateExpense={false} summary={summaryOf(chain)} />
  );
  const start = markup.indexOf(label);
  expect(start).toBeGreaterThan(-1);
  const rowMarkup = markup.slice(start, markup.indexOf("</tr>", start));
  const classes = VALUE_CELL.exec(rowMarkup)?.[1];
  if (classes === undefined) {
    throw new Error(`value cell not found for "${label}"`);
  }
  return classes;
}

const LOSS_ROWS = [
  "Lucro bruto",
  "Margem de contribuição",
  "Resultado operacional estimado",
];

describe("the chain in a loss", () => {
  it.each(LOSS_ROWS)("shows %s in the destructive tone", (label) => {
    expect(valueTone(LOSS, label).split(" ")).toContain("text-destructive");
  });

  it("keeps the subtotals that stayed positive in the ordinary tone", () => {
    // the sales are still above what was returned: only the lines from the CMV on went negative
    expect(valueTone(LOSS, "Vendas líquidas")).not.toContain(
      "text-destructive"
    );
  });

  it.each([
    "Vendas brutas",
    "Descontos",
    "Devoluções",
    "Custo das mercadorias",
  ])("keeps the line %s in the ordinary tone", (label) => {
    expect(valueTone(LOSS, label)).not.toContain("text-destructive");
  });

  it("keeps a line with a minus sign in the ordinary tone: red is only for a subtotal and the result", () => {
    const withMinusLine: Chain = { ...PROFIT, commercialSurcharges: "-5.00" };
    expect(valueTone(withMinusLine, "Acréscimos e frete")).not.toContain(
      "text-destructive"
    );
  });
});

describe("the chain in a profit", () => {
  it.each([...LOSS_ROWS, "Vendas líquidas", "Descontos"])(
    "shows %s in the ordinary tone",
    (label) => {
      expect(valueTone(PROFIT, label)).not.toContain("text-destructive");
    }
  );
});
