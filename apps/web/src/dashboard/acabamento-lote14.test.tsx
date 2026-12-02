import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KpiCards } from "../home/home-kpi-cards";
import type { HomeFigures } from "../home/use-home";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { labelPlace } from "../ui/charts/chart-bridge";
import { DeltaChip } from "../ui/kpi-card";
import { goalExpectedValue } from "./goal-pace";
import { ResultChain } from "./result-chain";
import { addDays } from "./result-period";

const TODAY = "2026-10-23";

function dailyDays(from: string, to: string) {
  const out: Record<string, number | string>[] = [];
  for (
    let moment = Date.parse(`${from}T00:00:00Z`);
    moment <= Date.parse(`${to}T00:00:00Z`);
    moment += 86_400_000
  ) {
    out.push({
      costs: "5.00",
      date: new Date(moment).toISOString().slice(0, 10),
      netSales: "20.00",
      operatingExpenses: "0.00",
      operatingResult: "15.00",
      salesCount: 1,
    });
  }
  return out;
}

function figures(ticket: string | null): HomeFigures {
  return {
    before: {
      cards: { netSales: "300.00", operatingResult: "150.00", salesCount: 30 },
      daily: dailyDays("2026-09-01", "2026-09-30"),
      period: { from: "2026-09-01", to: "2026-09-30" },
      quality: { itemLines: 30, itemLinesWithUnknownCost: 0 },
    } as unknown as StoredPeriodSummary,
    month: {
      cards: {
        marginPercent: "70.00",
        netSales: "460.00",
        operatingResult: "345.00",
        salesCount: 23,
        ticket,
      },
      daily: dailyDays("2026-10-01", TODAY),
      generatedAt: "2026-10-23T15:00:00.000Z",
      period: { from: "2026-10-01", to: "2026-10-31" },
      quality: {
        itemLines: 23,
        itemLinesWithUnknownCost: 0,
        level: "complete",
      },
    } as unknown as StoredPeriodSummary,
    today: TODAY,
  };
}

function tile(markup: string, id: string): string {
  const start = markup.indexOf(`id="${id}"`);
  expect(start).toBeGreaterThan(-1);
  const next = markup.indexOf('id="home-', start + 1);
  return markup.slice(start, next === -1 ? undefined : next);
}

describe("o cartão Ticket médio sem valor (PAI-06)", () => {
  it("sem valor não tem minigráfico, e com valor tem", () => {
    const without = renderToStaticMarkup(<KpiCards figures={figures(null)} />);
    expect(tile(without, "home-ticket")).not.toContain("data-kpi-spark");
    expect(tile(without, "home-month")).toContain("data-kpi-spark");
    const withValue = renderToStaticMarkup(
      <KpiCards figures={figures("20.00")} />
    );
    expect(tile(withValue, "home-ticket")).toContain("data-kpi-spark");
  });
});

describe("o chip sem mudança (PAI-39)", () => {
  const flat = {
    against: "vs. setembro",
    basis: "em relação a setembro (1 a 25/09)",
    money: false,
    spoken: "ficou igual",
    text: "0,0%",
    trend: "flat",
  } as const;

  it("escreve 'igual a setembro' em texto, sem o selo e sem o 0,0%", () => {
    const markup = renderToStaticMarkup(<DeltaChip delta={flat} />);
    expect(markup).toContain("igual a setembro");
    expect(markup).not.toContain("0,0%");
    expect(markup).not.toContain("rounded-full");
  });

  it("num período que não é mês inteiro não escreve 'igual a 1 a 7/09'", () => {
    const markup = renderToStaticMarkup(
      <DeltaChip delta={{ ...flat, against: "vs. 1 a 7/09" }} />
    );
    expect(markup).toContain("igual ao período anterior");
    expect(markup).not.toContain("1 a 7/09");
  });

  it("sem comparação nomeada o selo continua como era", () => {
    const { against: _against, ...bare } = flat;
    expect(renderToStaticMarkup(<DeltaChip delta={bare} />)).toContain("0,0%");
  });
});

describe("a cadeia com o sinal em coluna própria (PAI-45)", () => {
  const markup = renderToStaticMarkup(
    <ResultChain
      canCreateExpense={false}
      summary={
        {
          cards: {},
          chain: {
            anticipationFees: "0.00",
            cogs: "0.00",
            commercialSurcharges: "0.00",
            contributionMargin: "1250.00",
            discounts: "50.00",
            estimatedOperatingResult: "1250.00",
            grossProfit: "1250.00",
            grossSales: "1350.00",
            linkedExpenses: "0.00",
            netSales: "1250.00",
            operatingExpenses: "0.00",
            processingFees: "0.00",
            returns: "50.00",
          },
          daily: [
            {
              costs: "10.00",
              date: addDays("2026-10-01", 0),
              netSales: "50.00",
              operatingExpenses: "0.00",
              operatingResult: "40.00",
              salesCount: 1,
            },
          ],
          generatedAt: "2026-10-25T15:00:00.000Z",
          period: { from: "2026-10-01", to: "2026-10-31" },
          quality: {
            itemLines: 25,
            itemLinesWithUnknownCost: 0,
            level: "complete",
            missing: [],
          },
        } as unknown as StoredPeriodSummary
      }
    />
  );

  it("os nomes não levam parênteses e o sinal tem o seu texto para o leitor de tela", () => {
    expect(markup).not.toContain("(−)");
    expect(markup).not.toContain("(=)");
    expect(markup).toContain('<span class="sr-only">menos </span>Descontos');
    expect(markup).toContain(
      '<span class="sr-only">igual a </span>Vendas líquidas'
    );
    expect(markup).toContain('<span class="sr-only">mais </span>Acréscimos');
  });

  it("o pontilhado some em todas as linhas abaixo de 26 rem de cartão", () => {
    expect(markup).toContain("@max-[26rem]:hidden");
    expect(markup).not.toContain("@max-[19rem]:hidden");
  });
});

describe("onde a meta deveria estar hoje (PAI-58)", () => {
  it("é o alvo vezes o percentual esperado, em centavos exatos", () => {
    expect(
      goalExpectedValue(
        { kind: "net_sales", target: "1400.00" },
        { expectedPercent: 60 }
      )
    ).toBe("840.00");
    expect(
      goalExpectedValue(
        { kind: "net_sales", target: "10.01" },
        { expectedPercent: 50 }
      )
    ).toBe("5.01");
  });

  it("numa meta de contagem é um número inteiro", () => {
    expect(
      goalExpectedValue(
        { kind: "sale_count", target: "50" },
        { expectedPercent: 30 }
      )
    ).toBe("15");
  });
});

describe("o rótulo do melhor dia (PAI-14)", () => {
  it("num desenho estreito fica ancorado pela direita do anel, longe do eixo", () => {
    expect(labelPlace(200, 125, 270)).toEqual({ anchor: "end", x: 206 });
  });

  it("perto do eixo começa depois da folga, nunca colado a ele", () => {
    const place = labelPlace(20, 125, 270);
    expect(place.anchor).toBe("start");
    expect(place.x).toBeGreaterThanOrEqual(12);
  });

  it("num desenho largo continua centrado no anel, e preso às bordas perto delas", () => {
    expect(labelPlace(400, 125, 900)).toEqual({ anchor: "middle", x: 400 });
    expect(labelPlace(890, 125, 900).anchor).toBe("end");
    expect(labelPlace(10, 125, 900)).toEqual({ anchor: "start", x: 12 });
  });
});
