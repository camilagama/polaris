import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_TITLE_MAX } from "@/ui/empty-state";
import { helpTipTextProblem } from "@/ui/help-tip-text";
import type { AreaChartProps } from "@/ui/charts/on-demand";
import { ChartBlock, chartHelp, NumbersTable } from "./home-chart";
import type { ComponentProps } from "react";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";

/**
 * "Vendas por dia", closed (the static render is the first paint): the header with the (i), the best day and the
 * period, no total in sight, and the invisible table with every day. The drawing (the peak as the larger ring, a value
 * written only while a day is read) is in the e2e.
 */

const state = vi.hoisted(() => ({ hidden: false }));

vi.mock("../lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/hidden-values")>()),
  useHiddenValues: () => [state.hidden, () => undefined],
}));

vi.mock("@/ui/charts/on-demand", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/ui/charts/on-demand")>();
  return {
    ...original,
    OnDemandAreaChart: (props: AreaChartProps) => (
      <>
        <original.OnDemandAreaChart {...props} />
        <i
          data-axis-bottom={String(props.axisBottom)}
          data-drawing-label={props.label}
        />
      </>
    ),
  };
});

const TODAY = "2026-10-23";

function daily(from: string, to: string, net: (date: string) => string) {
  const out: Array<{ date: string; netSales: string; salesCount: number }> = [];
  for (
    let moment = Date.parse(`${from}T00:00:00Z`);
    moment <= Date.parse(`${to}T00:00:00Z`);
    moment += 86_400_000
  ) {
    const date = new Date(moment).toISOString().slice(0, 10);
    out.push({ date, netSales: net(date), salesCount: 1 });
  }
  return out;
}

// in the month of the chart the 17th sells 100,00, the 18th 1.840,00 and today 320,10; every other day, 50,00
const WEEK: Record<string, string> = {
  "2026-10-17": "100.00",
  "2026-10-18": "1840.00",
  "2026-10-23": "320.10",
};

function summaryOf(
  from: string,
  to: string,
  net: (date: string) => string,
  extra: Record<string, unknown> = {}
) {
  return {
    daily: daily(from, to, net),
    period: { from, to },
    ...extra,
  } as unknown as StoredPeriodSummary;
}

const MONTH = summaryOf(
  "2026-10-01",
  "2026-10-31",
  (date) => WEEK[date] ?? "50.00"
);
const IDLE = summaryOf("2026-10-01", "2026-10-31", () => "0.00");

describe("o bloco Vendas por dia", () => {
  const markup = renderToStaticMarkup(
    <ChartBlock summary={MONTH} today={TODAY} />
  );

  it("tem o (i) no título e não tem mais o segmentado 7 e 30 dias", () => {
    expect(markup).toContain('aria-label="Sobre Vendas por dia"');
    expect(markup).not.toContain('aria-label="Período do gráfico"');
    expect(markup).not.toContain("7 dias");
    expect(markup).not.toContain("30 dias");
  });

  it("diz o período embaixo, cortado em hoje", () => {
    expect(markup).toContain("1 a 23/10");
    expect(markup).not.toContain("Vendas líquidas de");
  });

  it("não tem 'Ver os números': os números são uma tabela invisível, fora do cabeçalho", () => {
    expect(markup).not.toContain("Ver os números");
    expect(markup).toContain('data-chart-data-table="hidden"');
  });

  it("um mês passado mostra o mês inteiro, não o corte em hoje", () => {
    const september = summaryOf("2026-09-01", "2026-09-30", () => "50.00");
    const past = renderToStaticMarkup(
      <ChartBlock summary={september} today={TODAY} />
    );
    expect(past).toContain("1 a 30/09");
    expect(past.match(/<th[^>]*scope="row"/g)).toHaveLength(30);
  });

  it("acima de 62 dias vem por mês, com o nome e a ajuda do mês", () => {
    const year = {
      daily: [
        {
          date: "2026-01-01",
          days: 31,
          netSales: "900.00",
          salesCount: 9,
          to: "2026-01-31",
          unknownDays: 0,
        },
        {
          date: "2026-02-01",
          days: 28,
          netSales: "800.00",
          salesCount: 8,
          to: "2026-02-28",
          unknownDays: 0,
        },
      ],
      granularity: "month",
      period: { from: "2026-01-01", to: "2026-02-28" },
    } as unknown as StoredPeriodSummary;
    const grouped = renderToStaticMarkup(
      <ChartBlock summary={year} today={TODAY} />
    );
    expect(grouped).toContain("Vendas por mês");
    expect(grouped).toContain("janeiro de 2026");
    expect(grouped).toContain("fevereiro de 2026");
    expect(grouped.match(/<th[^>]*scope="row"/g)).toHaveLength(2);
    expect(grouped).toContain('aria-label="Sobre Vendas por mês"');
  });
});

const DRAWING_LABEL = /data-drawing-label="([^"]*)"/;
const EMPTY_TITLE = /data-empty-title="" id="[^"]*">([^<]*)</;
const BOX_HEIGHT = /data-chart-(?:empty|loading)[^>]*style="height:(\d+)px"/;
const BEST_LINE = /data-best-line="">(.*?)<\/span><span class="text-muted/;
const BEST_LINE_CLASS = /class="([^"]*)" data-best-line/;
const TAGS = /<[^>]+>/g;
const SPACES = /\s+/;
const markupOf = (summary: StoredPeriodSummary) =>
  renderToStaticMarkup(<ChartBlock summary={summary} today={TODAY} />);
const textOf = (markup: string) =>
  markup.replace(TAGS, " ").split(SPACES).join(" ").trim();
const bestLine = (markup: string) =>
  textOf(BEST_LINE.exec(markup)?.[1] ?? "<missing>");
const boxHeight = (markup: string) => Number(BOX_HEIGHT.exec(markup)?.[1]);

describe("o período sem venda", () => {
  it("a caixa do gráfico fica, com a frase e o chão dentro dela, e guarda a altura que o gráfico terá (a prova de que é a mesma do gráfico pronto está no e2e)", () => {
    const empty = renderToStaticMarkup(
      <ChartBlock summary={IDLE} today={TODAY} />
    );
    const sold = renderToStaticMarkup(
      <ChartBlock summary={MONTH} today={TODAY} />
    );
    expect(empty).toContain("data-chart-empty");
    expect(empty).toContain("Sem vendas no período.");
    expect(empty).toContain("data-empty-state");
    expect(empty).toContain('role="status"');
    expect(EMPTY_TITLE.exec(empty)?.[1]?.length).toBeLessThanOrEqual(
      EMPTY_TITLE_MAX
    );
    expect(empty).toContain("data-chart-floor");
    expect(sold).not.toContain("Sem vendas no período.");
    expect(boxHeight(empty)).toBe(240);
    expect(boxHeight(empty)).toBe(boxHeight(sold));
  });

  it("a linha do melhor dia fica guardada, vazia e com a mesma altura, e o período continua embaixo", () => {
    const empty = renderToStaticMarkup(
      <ChartBlock summary={IDLE} today={TODAY} />
    );
    expect(bestLine(empty)).toBe("");
    expect(BEST_LINE_CLASS.exec(empty)?.[1]).toBe(
      BEST_LINE_CLASS.exec(markupOf(MONTH))?.[1]
    );
    expect(empty).toContain("min-h-6");
    expect(empty).toContain("1 a 23/10");
    expect(empty).not.toContain("Melhor dia");
    expect(empty).not.toContain("Ver os números");
  });

  it("um período só de devoluções não tem melhor dia: a linha fica vazia", () => {
    const refunds = summaryOf("2026-10-01", "2026-10-31", () => "-10.00");
    expect(bestLine(markupOf(refunds))).toBe("");
  });
});

const YEAR = {
  daily: [
    {
      date: "2026-01-01",
      days: 31,
      netSales: "900.00",
      salesCount: 9,
      to: "2026-01-31",
      unknownDays: 0,
    },
    {
      date: "2026-02-01",
      days: 28,
      netSales: "800.00",
      salesCount: 8,
      to: "2026-02-28",
      unknownDays: 0,
    },
  ],
  granularity: "month",
  period: { from: "2026-01-01", to: "2026-02-28" },
} as unknown as StoredPeriodSummary;

describe("a linha do melhor dia no topo do bloco", () => {
  beforeEach(() => {
    state.hidden = false;
  });

  it("por dia: 'Melhor dia: dd/mm, R$ X', no formato do Resultado, e o total do período não aparece à vista", () => {
    const markup = markupOf(MONTH);
    expect(bestLine(markup)).toBe("Melhor dia: 18/10, R$ 1.840,00");
    expect(textOf(markup)).not.toContain("R$ 3.260,10");
    expect(markup).toContain("R$ 3.260,10 no total");
  });

  it("por mês: 'Melhor mês: <mês>, R$ X'", () => {
    expect(bestLine(markupOf(YEAR))).toBe("Melhor mês: janeiro, R$ 900,00");
  });

  it("a linha guarda 24 px por dia e, por mês, 48 px abaixo de 360 px (o texto do mês não cabe em 264 px)", () => {
    expect(markupOf(MONTH)).toContain("min-h-6");
    expect(markupOf(MONTH)).not.toContain("min-h-12");
    expect(markupOf(YEAR)).toContain("min-h-12 min-[22.5rem]:min-h-6");
  });

  it("o valor é do tamanho da frase, em Geist, e não em mono", () => {
    const line = BEST_LINE.exec(markupOf(MONTH))?.[1] ?? "";
    expect(line).toContain("tabular-nums");
    expect(line).not.toContain("font-mono");
  });

  it("com 'Esconder valores' o valor do melhor dia sai mascarado, e o resumo também", () => {
    state.hidden = true;
    const markup = markupOf(MONTH);
    expect(bestLine(markup)).toBe("Melhor dia: 18/10, R$ •••• valor escondido");
    expect(markup).not.toContain("1.840,00</span>");
    expect(markup).not.toContain("3.260,10");
    expect(DRAWING_LABEL.exec(markup)?.[1]).toContain("valor escondido");
  });

  it("o resumo do gráfico continua dizendo o total", () => {
    expect(DRAWING_LABEL.exec(markupOf(MONTH))?.[1]).toContain(
      "R$ 3.260,10 no total"
    );
  });
});

const ROWS = /<tr/g;
const COLUMN_HEADERS = /<th[^>]*scope="col"/g;
const FOCUSABLE_IN_TABLE = /<table[\s\S]*(?:tabindex|<button|<a )/;
const ROW_HEADERS = /<th[^>]*scope="row"/g;

describe("a tabela invisível dos números (AC-6.1)", () => {
  const month = renderToStaticMarkup(
    <ChartBlock summary={MONTH} today={TODAY} />
  );

  it("a tabela está no bloco, com legenda, um dia por linha e as duas colunas", () => {
    expect(month).toContain("<table");
    expect(month).toContain("<caption");
    expect(month).toContain("do período mostrado");
    expect(month.match(COLUMN_HEADERS)).toHaveLength(2);
    // the header and one row a day up to today
    expect(month.match(ROWS)).toHaveLength(24);
    expect(month.match(ROW_HEADERS)).toHaveLength(23);
    expect(month).toContain("01/10/2026");
    expect(month).toContain("23/10/2026");
    expect(month).not.toContain("24/10/2026");
    expect(month).toContain("1.840,00");
    expect(month).toContain("320,10");
  });

  it("nenhuma célula da tabela entra na ordem de foco", () => {
    expect(month).not.toMatch(FOCUSABLE_IN_TABLE);
  });

  it("é a mesma tabela, à vista, quando o gráfico não abre", () => {
    const rows = [
      {
        key: "2026-10-23",
        label: "23/10",
        netSales: "320.10",
        tableLabel: "23/10/2026",
      },
    ] as unknown as ComponentProps<typeof NumbersTable>["rows"];
    const shown = renderToStaticMarkup(
      <NumbersTable grouped={false} id="numbers" rows={rows} visible />
    );
    expect(shown).toContain('data-chart-data-table="visible"');
    expect(shown).not.toContain('data-chart-data-table="hidden"');
    expect(shown.match(ROWS)).toHaveLength(2);
  });
});

describe("a ajuda do bloco", () => {
  it("diz como ler um dia, dentro do limite, e não fala de linha tracejada", () => {
    const text = chartHelp(false);
    expect(text).toBe(
      "Vendas líquidas de cada dia do período. Toque num dia para ver o valor."
    );
    expect(text).not.toContain("tracejada");
    expect(helpTipTextProblem(text)).toBeNull();
  });

  it("por mês, fala do mês", () => {
    const text = chartHelp(true);
    expect(text).toContain("cada mês");
    expect(helpTipTextProblem(text)).toBeNull();
  });
});

const AXIS_BOTTOM = /data-axis-bottom="([^"]*)"/;

describe("o canto dos dois eixos do gráfico", () => {
  const markup = renderToStaticMarkup(
    <ChartBlock summary={MONTH} today={TODAY} />
  );

  it("o rótulo de baixo do eixo vertical não é escrito, para não encostar na primeira data do eixo horizontal", () => {
    expect(AXIS_BOTTOM.exec(markup)?.[1]).toBe("false");
  });

  it("o texto lido pelo leitor de tela do gráfico é o de sempre", () => {
    expect(DRAWING_LABEL.exec(markup)?.[1]).toBe(
      "Vendas líquidas por dia, de 1 a 23/10: R$ 3.260,10 no total. A tabela dia a dia está no fim deste bloco."
    );
  });
});
