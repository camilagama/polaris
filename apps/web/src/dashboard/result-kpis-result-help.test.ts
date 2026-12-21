import { describe, expect, it } from "vitest";
import type { StoredDay } from "../lib/period-summary-cache";
import { type ResultKpiCards, resultKpis } from "./result-kpis";
import { addDays } from "./result-period";

function days(from: string, count: number): StoredDay[] {
  return Array.from({ length: count }, (_, index) => ({
    costs: "10.00",
    date: addDays(from, index),
    netSales: "50.00",
    operatingResult: "40.00",
    salesCount: 1,
  }));
}

const QUALITY = {
  anticipationFeesUnknown: 0,
  itemLinesWithUnknownCost: 0,
  processingFeesUnknown: 0,
};
const OCTOBER = { from: "2026-10-01", to: "2026-10-31" };
const SEPTEMBER = { from: "2026-09-01", to: "2026-09-30" };
const TODAY = "2026-10-25";
const SUMMED: ResultKpiCards = {
  marginPercent: "80.0",
  netSales: "1250.00",
  operatingResult: "1000.00",
  salesCount: 25,
  ticket: "50.00",
};

function resultHelp(
  cards: ResultKpiCards,
  previous: { days: StoredDay[]; period: typeof SEPTEMBER } | null
): string {
  return resultKpis({
    cards,
    daily: days("2026-10-01", 31),
    period: OCTOBER,
    previous,
    previousSales: previous,
    quality: QUALITY,
    today: TODAY,
  }).read(null).result.help;
}

describe("a frase do (i) do Resultado estimado", () => {
  const previous = { days: days("2026-09-01", 30), period: SEPTEMBER };

  it("diz com o que o chip compara quando o chip existe", () => {
    const help = resultHelp(SUMMED, previous);
    expect(help).toContain("de 1 a 25/10");
    expect(help.endsWith(" Compara com 1 a 25/09.")).toBe(true);
  });

  it("não diz que compara quando o cartão é o do período inteiro e não tem chip", () => {
    const help = resultHelp(
      { ...SUMMED, operatingResult: "1500.00" },
      previous
    );
    expect(help).toContain("do período inteiro");
    expect(help).not.toContain("Compara com");
  });
});
