import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KpiTile } from "@/ui/kpi-card";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { ChartBlockSkeleton } from "./home-chart";
import { RankingSkeleton } from "./home-figures";
import { KpiCards, KpiCardsSkeleton, NoFiguresCards } from "./home-kpi-cards";
import { todayIsQuiet } from "./home-kpis";
import { homeDayLine, homeUpdatedLines } from "./home-model";
import type { HomeFigures } from "./use-home";

const TODAY = "2026-10-23";
const SAO_PAULO = "America/Sao_Paulo";

type Day = Parameters<typeof todayIsQuiet>[0][number];

const day = (date: string, netSales: string, salesCount: number): Day => ({
  date,
  netSales,
  salesCount,
});

describe("a linha da data sob o título (PAI-03, PAI-23)", () => {
  it("escreve a mesma leitura por extenso e curta, com 'às' preso à hora", () => {
    expect(homeUpdatedLines("2026-10-23T15:00:00.000Z", SAO_PAULO)).toEqual({
      long: "Sexta-feira, 23 de outubro · atualizado às 12:00",
      short: "Sex., 23/10 · atualizado às 12:00",
    });
  });

  it("a curta do dia mais longo do ano de semana e de mês cabe em 40 caracteres", () => {
    const lines = homeUpdatedLines("2026-09-30T15:00:00.000Z", SAO_PAULO);
    expect(lines?.long).toBe(
      "Quarta-feira, 30 de setembro · atualizado às 12:00"
    );
    expect(lines?.short).toBe("Qua., 30/09 · atualizado às 12:00");
    expect(lines?.short.length).toBeLessThanOrEqual(40);
  });

  it("os sete dias têm a sua abreviatura", () => {
    const shorts = [18, 19, 20, 21, 22, 23, 24].map(
      (dayOfMonth) =>
        homeUpdatedLines(
          `2026-10-${dayOfMonth}T15:00:00.000Z`,
          SAO_PAULO
        )?.short.split(",")[0]
    );
    expect(shorts).toEqual([
      "Dom.",
      "Seg.",
      "Ter.",
      "Qua.",
      "Qui.",
      "Sex.",
      "Sáb.",
    ]);
  });

  it("um instante que não é data não escreve nada", () => {
    expect(homeUpdatedLines("ontem", SAO_PAULO)).toBeNull();
  });

  it("no erro dos números, o dia da loja basta e não depende de nenhuma leitura", () => {
    expect(homeDayLine("2026-10-23")).toBe("Sexta-feira, 23 de outubro");
    expect(homeDayLine("2026-03-08")).toBe("Domingo, 8 de março");
  });
});

describe("Vendas hoje sem venda (PAI-70)", () => {
  it("hoje sem venda e sem devolução é um dia quieto: a linha acabaria numa queda que é só o dia por começar", () => {
    expect(
      todayIsQuiet([day("2026-10-22", "80.00", 2), day(TODAY, "0.00", 0)])
    ).toBe(true);
  });

  it("uma venda, ou só uma devolução, não é dia quieto", () => {
    expect(todayIsQuiet([day(TODAY, "20.00", 1)])).toBe(false);
    expect(todayIsQuiet([day(TODAY, "-8.00", 0)])).toBe(false);
  });

  it("sem série não há o que desenhar", () => {
    expect(todayIsQuiet([])).toBe(true);
  });
});

function figures(todaySold: boolean): HomeFigures {
  const month: Day[] = [];
  for (let dayOfMonth = 1; dayOfMonth <= 23; dayOfMonth += 1) {
    const date = `2026-10-${String(dayOfMonth).padStart(2, "0")}`;
    const sold = todaySold || date < TODAY;
    month.push(day(date, sold ? "20.00" : "0.00", sold ? 1 : 0));
  }
  const full = (daily: Day[], from: string, to: string) =>
    ({
      cards: {
        marginPercent: "70.00",
        netSales: "460.00",
        operatingResult: "345.00",
        salesCount: 23,
        ticket: "20.00",
      },
      daily,
      generatedAt: "2026-10-23T15:00:00.000Z",
      period: { from, to },
      quality: {
        itemLines: 23,
        itemLinesWithUnknownCost: 0,
        level: "complete",
      },
    }) as unknown as StoredPeriodSummary;
  return {
    before: full([], "2026-09-01", "2026-09-30"),
    month: full(month, "2026-10-01", "2026-10-31"),
    today: TODAY,
  };
}

function todayCard(markup: string): string {
  const start = markup.indexOf('id="home-today"');
  const end = markup.indexOf("data-kpi=", start);
  return markup.slice(start, end === -1 ? undefined : end);
}

describe("o cartão Vendas hoje", () => {
  it("com venda hoje desenha a linha dos 30 dias e a (i) a anuncia", () => {
    const markup = renderToStaticMarkup(<KpiCards figures={figures(true)} />);
    const card = todayCard(markup);
    expect(card).toContain("data-kpi-spark");
  });

  it("sem venda hoje não desenha a linha nem o controle dela, e a (i) não fala de linha", () => {
    const markup = renderToStaticMarkup(<KpiCards figures={figures(false)} />);
    const card = todayCard(markup);
    expect(card).not.toContain("data-kpi-spark");
    expect(card).not.toContain('type="range"');
    expect(markup).not.toContain("Linha: os últimos 30 dias.");
    expect(card).toContain("Nenhuma venda ainda");
  });

  it("sem a linha o cartão guarda o lugar dela no celular, para a altura não mudar quando ela chegar", () => {
    const card = todayCard(
      renderToStaticMarkup(<KpiCards figures={figures(false)} />)
    );
    expect(card).toContain("h-7.5");
  });
});

describe("os quatro cartões em duas colunas no celular (PAI-10)", () => {
  it("a faixa é de uma coluna abaixo de 360 px (com a letra grande ela volta a uma), duas de 360 a 1279 e quatro daí", () => {
    for (const markup of [
      renderToStaticMarkup(<KpiCards figures={figures(true)} />),
      renderToStaticMarkup(<KpiCardsSkeleton />),
      renderToStaticMarkup(<NoFiguresCards today={TODAY} />),
    ]) {
      const row = markup.slice(markup.indexOf("<div"), markup.indexOf(">"));
      expect(row).toContain("grid-cols-1");
      expect(row).toContain("min-[22.5rem]:grid-cols-2");
      expect(row).toContain("xl:grid-cols-4");
    }
  });

  it("todo cartão do Início é de duas colunas, também o que ainda espera e o sem conexão", () => {
    const skeleton = renderToStaticMarkup(<KpiCardsSkeleton />);
    expect(skeleton.match(/min-\[22\.5rem\]:max-md:block/g)).toHaveLength(4);
    const offline = renderToStaticMarkup(<NoFiguresCards today={TODAY} />);
    expect(offline.match(/min-\[22\.5rem\]:max-md:grid-cols-1/g)).toHaveLength(
      4
    );
  });

  it("a linha de apoio do cartão de duas colunas guarda o lugar de duas linhas e o texto nunca é cortado", () => {
    const markup = renderToStaticMarkup(
      <KpiTile
        entity="sales"
        id="x"
        note="Nenhuma venda ainda"
        pairs
        title="Vendas hoje"
        value="R$ 0,00"
      />
    );
    expect(markup).toContain("min-[22.5rem]:max-md:min-h-9");
    expect(markup).not.toContain("truncate");
    expect(markup).toContain("Nenhuma venda ainda");
  });

  it("o cartão que não é de duas colunas (o do Resultado) não leva nenhuma classe de coluna", () => {
    const markup = renderToStaticMarkup(
      <KpiTile
        entity="sales"
        id="x"
        note="3 vendas"
        title="Vendas"
        value="R$ 1,00"
      />
    );
    expect(markup).not.toContain("min-[22.5rem]");
  });
});

describe("os esqueletos do gráfico e dos mais vendidos (PAI-65)", () => {
  it("o do gráfico é a grade que pulsa do bloco, com a linha do melhor dia e o período em barras, e a frase só para o leitor de tela", () => {
    const markup = renderToStaticMarkup(<ChartBlockSkeleton />);
    expect(markup).toContain('role="status"');
    expect(markup).toContain("Carregando o gráfico…");
    expect(markup).toContain("data-chart-skeleton");
    expect(markup).toContain("sr-only");
  });

  it("por mês o esqueleto guarda as duas linhas da linha do melhor mês abaixo de 22,5 rem, e por dia só uma", () => {
    const byMonth = renderToStaticMarkup(<ChartBlockSkeleton grouped />);
    expect(byMonth).toContain("min-h-12 min-[22.5rem]:min-h-6");
    expect(renderToStaticMarkup(<ChartBlockSkeleton />)).not.toContain(
      "min-[22.5rem]"
    );
  });

  it("o dos mais vendidos tem cinco linhas da forma da linha: miniatura, nome e barra", () => {
    const markup = renderToStaticMarkup(<RankingSkeleton />);
    expect(markup).toContain("Carregando os mais vendidos…");
    expect(markup.match(/size-8/g)).toHaveLength(5);
    expect(markup.match(/h-1\.5/g)).toHaveLength(5);
  });
});
