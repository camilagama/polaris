import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import type { PeriodQuality } from "./dashboard-model";
import { QualityBanner } from "./quality-banner";
import { ResultChain } from "./result-chain";
import { ResultChart } from "./result-chart";
import { addDays } from "./result-period";

/**
 * "Incompleta" in one form on the Resultado: the warning of the screen is the one source, the rest is a short mark. The
 * strip under the closed warning, the one (i) of the chart, the legend under the title on a phone, and the notes
 * without italics.
 */

function summary(unknown: readonly number[]): StoredPeriodSummary {
  return {
    cards: {
      items: 25,
      marginPercent: "41.20",
      netSales: "1250.00",
      operatingResult: "1000.00",
      salesCount: 25,
      ticket: "50.00",
    },
    chain: {
      anticipationFees: "0.00",
      cogs: "250.00",
      commercialSurcharges: "0.00",
      contributionMargin: "1000.00",
      discounts: "0.00",
      estimatedOperatingResult: "1000.00",
      grossProfit: "1000.00",
      grossSales: "1250.00",
      linkedExpenses: "0.00",
      netSales: "1250.00",
      operatingExpenses: "0.00",
      processingFees: "0.00",
      returns: "0.00",
    },
    daily: Array.from({ length: 31 }, (_, index) => ({
      costs: unknown.includes(index + 1) ? null : "10.00",
      date: addDays("2026-10-01", index),
      netSales: index < 25 ? "50.00" : "0.00",
      operatingExpenses: "0.00",
      operatingResult: unknown.includes(index + 1) ? null : "40.00",
      salesCount: index < 25 ? 1 : 0,
    })),
    generatedAt: "2026-10-25T15:00:00.000Z",
    period: { from: "2026-10-01", to: "2026-10-31" },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 25,
      itemLinesWithUnknownCost: unknown.length,
      level: unknown.length > 0 ? "partial" : "complete",
      linkedExpenses: 0,
      missing: unknown.length > 0 ? ["unknown_cost"] : [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 25,
    },
  } as unknown as StoredPeriodSummary;
}

const chart = (value: StoredPeriodSummary) =>
  renderToStaticMarkup(
    <ResultChart source="server" summary={value} timezone="America/Sao_Paulo" />
  );

const partial: PeriodQuality = {
  anticipationFeesUnknown: 0,
  itemLines: 300,
  itemLinesWithUnknownCost: 262,
  level: "partial",
  linkedExpenses: 0,
  missing: ["unknown_cost"],
  operatingExpenses: 3,
  processingFeesUnknown: 0,
  salesCount: 1300,
};

const HELP_TIPS = /data-slot="help-tip"/g;
const HELP_NAME = /aria-label="Sobre ([^"]*)"/g;
const DESCRIPTION = /<div[^>]*data-slot="alert-description"[^>]*>/;
const LEGEND = /<ul[^>]*data-chart-legend=""[^>]*>/;

describe("the warning strip (PAI-32)", () => {
  it("takes the 16 px that the description puts under a paragraph that is not the last child off the first line", () => {
    const html = renderToStaticMarkup(<QualityBanner quality={partial} />);
    const description = html.match(DESCRIPTION)?.[0];
    expect(description).toContain("[&amp;_p:not(:last-child)]:mb-0");
  });
});

describe("the chart of an incomplete estimate (PAI-33, PAI-34, PAI-35)", () => {
  const markup = chart(summary([3, 12, 21]));

  it("has the (i) once, named by the title, and no second (i) for the lines", () => {
    expect(markup.match(HELP_TIPS)).toHaveLength(1);
    expect([...markup.matchAll(HELP_NAME)].map((match) => match[1])).toEqual([
      "Vendas × custos por dia",
    ]);
  });

  it("says no seal of the estimate and writes the days without cost in the note line", () => {
    expect(markup).not.toContain("estimativa incompleta");
    expect(markup).toContain("3 de 25 dias sem custo informado.");
  });

  it("names the costs by one word in the legend, left under the title and at the right from 760 px", () => {
    const legend = markup.match(LEGEND)?.[0] ?? "";
    expect(legend).toContain("justify-start");
    expect(legend).toContain("md:justify-end");
    expect(markup).not.toContain("Custos (CMV");
  });
});

describe("the notes of the chain and of the parts without italics (PAI-33, PAI-48)", () => {
  it("writes no italic in the chain with a note and a part with an asterisk", () => {
    const html = renderToStaticMarkup(
      <ResultChain canCreateExpense={false} summary={summary([3, 12, 21])} />
    );
    expect(html).toContain("Não inclui 3 itens sem custo conhecido.");
    expect(html).toContain("text-warning");
    expect(html).not.toContain("italic");
  });

  it("ties the asterisk of a part to the warning of the screen by a line under the list", () => {
    const html = renderToStaticMarkup(
      <ResultChain canCreateExpense={false} summary={summary([3])} />
    );
    expect(html).toContain('aria-hidden="true">*</span>');
    expect(html).toContain("* O que falta está no aviso de estimativa, acima.");
  });
});

describe("the note line never wraps: a count that names a month stays out of it", () => {
  const byMonth = (): StoredPeriodSummary => {
    const base = summary([]);
    return {
      ...base,
      daily: [
        {
          costs: null,
          date: "2026-09-01",
          days: 30,
          netSales: "500.00",
          operatingExpenses: "0.00",
          operatingResult: null,
          salesCount: 5,
          to: "2026-09-30",
          unknownDays: 2,
        },
        {
          costs: "100.00",
          date: "2026-10-01",
          days: 25,
          netSales: "750.00",
          operatingExpenses: "0.00",
          operatingResult: "650.00",
          salesCount: 8,
          to: "2026-10-25",
          unknownDays: 0,
        },
      ],
      granularity: "month",
      period: { from: "2026-01-01", to: "2026-10-25" },
      quality: {
        ...base.quality,
        itemLinesWithUnknownCost: 2,
        level: "partial",
        missing: ["unknown_cost"],
      },
    } as unknown as StoredPeriodSummary;
  };

  it("says no count in the note line when the unknown days are in one month, and the hatch of the legend still names the month", () => {
    const markup = chart(byMonth());
    expect(markup).not.toContain("dias sem custo informado.</span>");
    expect(markup).toContain("mês com dia sem custo informado");
  });
});
