import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { KpiCards } from "./home-kpi-cards";
import type { HomeFigures } from "./use-home";

const TODAY = "2026-10-23";

const SPARK = 'data-kpi-spark=""';

const CARDS = ["home-month", "home-result", "home-ticket"];

interface Day {
  costs: string | null;
  date: string;
  netSales: string;
  operatingExpenses: string;
  operatingResult: string | null;
  salesCount: number;
}

function days(sold: boolean): Day[] {
  const out: Day[] = [];
  for (let day = 1; day <= 23; day += 1) {
    out.push({
      costs: sold ? "5.00" : null,
      date: `2026-10-${String(day).padStart(2, "0")}`,
      netSales: sold ? "20.00" : "0.00",
      operatingExpenses: "0.00",
      operatingResult: sold ? "15.00" : "0.00",
      salesCount: sold ? 1 : 0,
    });
  }
  return out;
}

/** October to the 23rd with the cost informed; `sold` is whether it had sales, `series` whether the copy has the days. */
function figures({
  series = true,
  sold = true,
}: {
  series?: boolean;
  sold?: boolean;
} = {}): HomeFigures {
  const lines = sold ? 23 : 0;
  return {
    before: {
      cards: { netSales: "300.00", operatingResult: "150.00", salesCount: 30 },
      daily: [],
      period: { from: "2026-09-01", to: "2026-09-30" },
      quality: { itemLines: 30, itemLinesWithUnknownCost: 0 },
    } as unknown as StoredPeriodSummary,
    month: {
      cards: {
        marginPercent: sold ? "70.00" : null,
        netSales: sold ? "460.00" : "0.00",
        operatingResult: sold ? "345.00" : "0.00",
        salesCount: lines,
        ticket: sold ? "20.00" : null,
      },
      daily: series ? days(sold) : [],
      generatedAt: "2026-10-23T15:00:00.000Z",
      period: { from: "2026-10-01", to: "2026-10-31" },
      quality: {
        itemLines: lines,
        itemLinesWithUnknownCost: 0,
        level: "complete",
      },
    } as unknown as StoredPeriodSummary,
    today: TODAY,
  };
}

/** The markup of one card, from its id to the next card. */
function card(value: HomeFigures, id: string): string {
  const markup = renderToStaticMarkup(<KpiCards figures={value} todayShown />);
  const start = markup.indexOf(`id="${id}"`);
  expect(start).toBeGreaterThan(-1);
  const next = markup.indexOf('id="home-', start + 1);
  return markup.slice(start, next === -1 ? undefined : next);
}

describe("os cartões do mês: a linha do dia a dia", () => {
  it("o mês com vendas desenha a linha nos três cartões, com a faixa para ler um dia", () => {
    const value = figures();
    for (const id of CARDS) {
      expect(card(value, id), id).toContain(SPARK);
    }
    expect(card(value, "home-result")).toContain('type="range"');
  });

  it("o mês sem nenhuma venda não desenha linha em cartão nenhum", () => {
    const value = figures({ sold: false });
    for (const id of CARDS) {
      expect(card(value, id), id).not.toContain(SPARK);
    }
  });

  it("a cópia guardada antes da série existir, com vendas e sem os dias, não desenha linha", () => {
    const value = figures({ series: false });
    for (const id of CARDS) {
      expect(card(value, id), id).not.toContain(SPARK);
    }
  });

  it("o ticket do mês sem venda diz que não houve venda no período", () => {
    expect(card(figures({ sold: false }), "home-ticket")).toContain(
      "Sem vendas no período"
    );
  });
});
