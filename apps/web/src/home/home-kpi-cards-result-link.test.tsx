import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { ChartBlock } from "./home-chart";
import { KpiCards, type MonthPart } from "./home-kpi-cards";
import { HomeRoleProvider } from "./home-parts";
import type { HomeFigures } from "./use-home";

const TODAY = "2026-10-23";

const CARD_LINK = /<a\b[^>]*href="([^"]*)"[^>]*>Resultado estimado<\/a>/;
const CHART_LINK = /<a\b[^>]*data-slot="card-frame-link"[^>]*>/;
const HREF = /href="([^"]*)"/;

const summary = (from: string, to: string) =>
  ({
    cards: {
      marginPercent: "70.00",
      netSales: "20.00",
      operatingResult: "15.00",
      salesCount: 1,
      ticket: "20.00",
    },
    daily: [
      {
        costs: "5.00",
        date: from,
        netSales: "20.00",
        operatingExpenses: "0.00",
        operatingResult: "15.00",
        salesCount: 1,
      },
    ],
    generatedAt: "2026-10-23T15:00:00.000Z",
    period: { from, to },
    quality: {
      itemLines: 1,
      itemLinesWithUnknownCost: 0,
      level: "complete",
    },
  }) as unknown as StoredPeriodSummary;

const FIGURES: HomeFigures = {
  before: summary("2026-09-01", "2026-09-30"),
  month: summary("2026-10-01", "2026-10-31"),
  today: TODAY,
};

const chosen = (from: string, to: string): MonthPart => ({
  kind: "period",
  source: {
    comparison: null,
    kind: "period",
    salesComparison: null,
    summary: summary(from, to),
    today: TODAY,
  },
});

const cards = (month?: MonthPart) =>
  renderToStaticMarkup(
    <KpiCards figures={FIGURES} {...(month ? { month } : {})} />
  );

const cardHref = (month?: MonthPart) =>
  CARD_LINK.exec(cards(month))?.[1]?.replaceAll("&amp;", "&") ?? null;

function chartHref(from: string, to: string): string | null {
  const markup = renderToStaticMarkup(
    <HomeRoleProvider value="owner">
      <ChartBlock summary={summary(from, to)} today={TODAY} />
    </HomeRoleProvider>
  );
  const link = CHART_LINK.exec(markup)?.[0] ?? "";
  return HREF.exec(link)?.[1]?.replaceAll("&amp;", "&") ?? null;
}

describe("o link do cartão Resultado estimado", () => {
  it("com 30 dias, abre o Resultado em 30 dias", () => {
    expect(cardHref(chosen("2026-09-24", TODAY))).toBe(
      "/dashboard?periodo=30-dias"
    );
  });

  it("com um intervalo digitado, abre o Resultado nas mesmas datas", () => {
    expect(cardHref(chosen("2026-10-05", "2026-10-12"))).toBe(
      "/dashboard?de=2026-10-05&ate=2026-10-12"
    );
  });

  it.each([
    ["Este mês", "2026-10-01", "2026-10-31", "/dashboard"],
    [
      "Mês passado",
      "2026-09-01",
      "2026-09-30",
      "/dashboard?periodo=mes-passado",
    ],
    ["30 dias", "2026-09-24", TODAY, "/dashboard?periodo=30-dias"],
    ["Este ano", "2026-01-01", TODAY, "/dashboard?periodo=este-ano"],
    [
      "intervalo",
      "2026-08-10",
      "2026-10-02",
      "/dashboard?de=2026-08-10&ate=2026-10-02",
    ],
  ])(
    "%s: o cartão e o 'Ver o resultado' do gráfico levam ao mesmo endereço",
    (_name, from, to, href) => {
      expect(cardHref(chosen(from, to))).toBe(href);
      expect(chartHref(from, to)).toBe(href);
    }
  );

  it("sem período escolhido, abre o Resultado como o menu", () => {
    expect(cardHref()).toBe("/dashboard");
  });

  it.each([
    ["no mesmo mês", "2026-10-31", "/dashboard"],
    ["no mês seguinte", "2026-11-05", "/dashboard?periodo=mes-passado"],
    [
      "dois meses depois",
      "2026-12-01",
      "/dashboard?de=2026-10-01&ate=2026-10-31",
    ],
  ])(
    "o mês de uma cópia, visto %s, abre o Resultado no mês do cartão",
    (_name, addressDay, href) => {
      const markup = renderToStaticMarkup(
        <KpiCards addressDay={addressDay} figures={FIGURES} />
      );
      expect(CARD_LINK.exec(markup)?.[1]?.replaceAll("&amp;", "&")).toBe(href);
    }
  );

  it("enquanto o período escolhido carrega, o esqueleto não tem link", () => {
    const markup = cards({ kind: "loading" });
    expect(markup).toContain("Carregando o período…");
    expect(markup).not.toContain('href="/dashboard');
  });
});
