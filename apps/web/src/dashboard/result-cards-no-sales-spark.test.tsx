import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { ResultCards } from "./result-cards";
import { addDays } from "./result-period";

/** A period with no sale at all has no line to draw, even when it has the 3 days a line needs. */
const FIRST_DAY = "2026-10-01";
const DAYS = 3;
const SPARK_MARK = "data-kpi-spark";

/** `DAYS` days, each with `sales` sales of 50.00 and a cost of 10.00 per sale. */
function summaryWith(sales: number): StoredPeriodSummary {
  const netSales = (50 * sales).toFixed(2);
  const operatingResult = (40 * sales).toFixed(2);
  return {
    cards: {
      items: sales * DAYS,
      marginPercent: sales > 0 ? "80.00" : null,
      netSales: (50 * sales * DAYS).toFixed(2),
      operatingResult: (40 * sales * DAYS).toFixed(2),
      salesCount: sales * DAYS,
      ticket: sales > 0 ? "50.00" : null,
    },
    chain: {} as StoredPeriodSummary["chain"],
    daily: Array.from({ length: DAYS }, (_, index) => ({
      costs: (10 * sales).toFixed(2),
      date: addDays(FIRST_DAY, index),
      netSales,
      operatingExpenses: "0.00",
      operatingResult,
      salesCount: sales,
    })),
    generatedAt: "2026-10-25T15:00:00.000Z",
    period: { from: FIRST_DAY, to: addDays(FIRST_DAY, DAYS - 1) },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: sales * DAYS,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: sales * DAYS,
    },
  } as unknown as StoredPeriodSummary;
}

function cardsWith(sales: number): string {
  return renderToStaticMarkup(
    <ResultCards
      comparison={null}
      onOpenSales={null}
      salesComparison={null}
      summary={summaryWith(sales)}
      today={addDays(FIRST_DAY, DAYS - 1)}
    />
  );
}

describe("o gráfico de linha dos cartões do Resultado sem vendas", () => {
  it("é desenhado com 3 dias de vendas e não é com 3 dias sem nenhuma venda", () => {
    expect(cardsWith(1)).toContain(SPARK_MARK);
    expect(cardsWith(0)).not.toContain(SPARK_MARK);
  });
});
