import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import { knownRuns } from "../ui/charts/chart-data";
import { GapSeries } from "../ui/charts/chart-gaps";
import { NumbersTable, ResultChart } from "./result-chart";
import { addDays } from "./result-period";
import { resultSeries, supportParts } from "./result-series";

/**
 * The markup of "Vendas × custos por dia" (AC-9 and AC-11): the five sentences of support, the
 * summary a screen reader gets (`role="img"`) and the invisible table of the numbers, where a
 * day of unknown cost says "sem custo informado", never R$ 0,00. The drawing itself is measured in the browser.
 */

// the plot is measured by the browser and is not in the markup of the server: the gap series is drawn here inside a
// stand-in of the context of the blocks (seven days, 70 px each), the rest of the module is the real one
vi.mock("../ui/bklit/charts/chart-context", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useChart: () => {
    const data = Array.from({ length: 7 }, (_, index) => ({
      date: new Date(2026, 9, index + 1),
      drawn: 10,
      drawnSecondary: index % 2 === 1 ? 5 : undefined,
      label: String(index + 1),
      raw: 10,
      rawSecondary: index % 2 === 1 ? 5 : null,
    }));
    return {
      data,
      innerHeight: 100,
      innerWidth: 420,
      isLoaded: true,
      tooltipData: null,
      xScale: (date: Date) => (date.getDate() - 1) * 70,
    };
  },
  useYScale: () => (value: number) => 100 - value * 5,
}));

// the drawing is lazy and the markup of the server has only its placeholder: the props the screen hands it (the summary
// for a screen reader and the legend of the hatch) are copied into attributes of an element beside the real one
const hiddenValues = vi.hoisted(() => ({ hidden: false }));

vi.mock("../lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/hidden-values")>()),
  useHiddenValues: () => [hiddenValues.hidden, () => undefined],
}));

vi.mock("../ui/charts/on-demand", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../ui/charts/on-demand")>();
  return {
    ...original,
    OnDemandAreaChart: (
      props: Parameters<typeof original.OnDemandAreaChart>[0]
    ) => (
      <>
        <original.OnDemandAreaChart {...props} />
        <i
          data-drawing-label={props.label}
          data-first-note={props.readingNote?.(0) ?? ""}
          data-notes={props.data
            .map((_, index) => props.readingNote?.(index) ?? "")
            .join("|")}
          data-hatch-legend={props.secondary?.unknown?.legend ?? ""}
          data-hatch-text={props.secondary?.unknown?.text ?? ""}
        />
      </>
    ),
  };
});

const ZONE = "America/Sao_Paulo";
// October 2026 read on the 25th at noon of the store
const READ = "2026-10-25T15:00:00.000Z";

/** October with the days of `unknown` (day numbers) of unknown cost, and `surcharges` in the chain. */
function october(
  unknown: readonly number[],
  surcharges = "0.00"
): StoredPeriodSummary {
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
      commercialSurcharges: surcharges,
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
    daily: Array.from({ length: 31 }, (_, index) => {
      const date = addDays("2026-10-01", index);
      const sold = index < 25;
      const known = !unknown.includes(index + 1);
      const cost = sold ? "10.00" : "0.00";
      const result = sold ? "40.00" : "0.00";
      return {
        costs: known ? cost : null,
        date,
        netSales: sold ? "50.00" : "0.00",
        operatingExpenses: "0.00",
        operatingResult: known ? result : null,
        salesCount: sold ? 1 : 0,
      };
    }),
    generatedAt: READ,
    period: { from: "2026-10-01", to: "2026-10-31" },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 25,
      itemLinesWithUnknownCost: unknown.length,
      level: unknown.length > 0 ? "incomplete" : "complete",
      linkedExpenses: 0,
      missing: [],
      operatingExpenses: 0,
      processingFeesUnknown: 0,
      salesCount: 25,
    },
  } as StoredPeriodSummary;
}

const chart = (summary: StoredPeriodSummary) =>
  renderToStaticMarkup(
    <ResultChart source="server" summary={summary} timezone={ZONE} />
  );

/** The text of a piece of markup, read tag by tag. */
function text(markup: string) {
  let out = "";
  let inTag = false;
  for (const char of markup) {
    if (char === "<") {
      inTag = true;
    } else if (char === ">") {
      inTag = false;
    } else if (!inTag) {
      out += char;
    }
  }
  return out.replaceAll("&quot;", '"');
}

const CUTS_TEXT = /max-h-|line-clamp/;
function support(summary: StoredPeriodSummary): string {
  const { count, tail } = supportParts(
    resultSeries(summary.daily ?? [], "2026-10-25"),
    summary.chain
  );
  return [count, tail].filter((part) => part !== null).join(" ");
}
const DRAWING_LABEL = /data-drawing-label="([^"]*)"/;
const drawingLabel = (markup: string) => markup.match(DRAWING_LABEL)?.[1] ?? "";
const COSTS_LEGEND_ITEM =
  /<li class="([^"]*)"><svg[^>]*>(?:(?!<\/li>).)*Custos<\/li>/s;
const costsLegendItem = (markup: string) =>
  markup.match(COSTS_LEGEND_ITEM)?.[1] ?? "legend item not found";
const COSTS_TOTAL = /<dt[^>]*>Custos<\/dt>/;
const THIRD_ROW = /<tr[^>]*>(?:(?!<\/tr>).)*03\/10\/2026.*?<\/tr>/s;
const EQUALITY = "A diferença entre as duas linhas";
const ALL_UNKNOWN = Array.from({ length: 25 }, (_, index) => index + 1);

describe("the sentence of support of the chart, in its five cases (AC-11)", () => {
  it("1. every day known, no surcharge: the equality", () => {
    expect(support(october([]))).toBe(
      "Custos: CMV e taxas no dia da venda; despesas sem venda, na competência. A diferença entre as duas linhas é o resultado estimado do dia."
    );
  });

  it("2. every day known, a surcharge: says the lines are not the result, no equality", () => {
    const said = support(october([], "12.00"));
    expect(said).toBe(
      "Custos: CMV e taxas no dia da venda; despesas sem venda, na competência. Com acréscimos nas vendas, a diferença entre as linhas não é o resultado do dia."
    );
    expect(said).not.toContain(EQUALITY);
  });

  it("3. 3 of 25 days unknown, no surcharge: the count, then the equality on the days without the hatch", () => {
    expect(support(october([3, 12, 21]))).toBe(
      "3 de 25 dias sem custo informado. Custos: CMV e taxas no dia da venda; despesas sem venda, na competência. A diferença entre as duas linhas é o resultado estimado do dia nos dias sem hachura."
    );
  });

  it("4. 3 of 25 days unknown, a surcharge: the count, then the sentence that the lines are not the result", () => {
    const said = support(october([3, 12, 21], "12.00"));
    expect(said).toBe(
      "3 de 25 dias sem custo informado. Custos: CMV e taxas no dia da venda; despesas sem venda, na competência. Com acréscimos nas vendas, a diferença entre as linhas não é o resultado do dia."
    );
    expect(said).not.toContain(EQUALITY);
  });

  it("5. no day known: the count and the competence, no equality", () => {
    for (const surcharges of ["0.00", "12.00"]) {
      expect(support(october(ALL_UNKNOWN, surcharges))).toBe(
        "25 de 25 dias sem custo informado. Despesas do período entram no dia da competência."
      );
    }
  });
});

/** October with the days of `unknown` lacking only the fee: no item line has an unknown cost, some fee is unknown. */
function onlyFee(unknown: readonly number[]): StoredPeriodSummary {
  const summary = october(unknown);
  return {
    ...summary,
    quality: {
      ...summary.quality,
      itemLinesWithUnknownCost: 0,
      processingFeesUnknown: 2,
    },
  };
}

describe("when only the fee is missing, the chart says the fee and not the cost (RES-T2)", () => {
  const said = (summary: StoredPeriodSummary) =>
    text(chart(summary).match(THIRD_ROW)?.[0] ?? "");

  it("says it in the table, in the cost and in the result of an unknown day", () => {
    const row = said(onlyFee([3]));
    expect(row.match(/sem taxa informada/g)).toHaveLength(2);
    expect(row).not.toContain("sem custo informado");
  });

  it("says it in the summary of the drawing and in the legend of the hatch", () => {
    const markup = chart(onlyFee([3, 12, 21]));
    expect(drawingLabel(markup)).toContain("3 de 25 dias sem taxa informada");
    expect(drawingLabel(markup)).not.toContain("sem custo informado");
    expect(markup).toContain('data-hatch-legend="dia sem taxa informada"');
    expect(markup).toContain('data-hatch-text="sem taxa informada"');
  });

  it("keeps the words of the cost in the summary and in the hatch when a cost is what is missing", () => {
    const markup = chart(october([3, 12, 21]));
    expect(drawingLabel(markup)).toContain("3 de 25 dias sem custo informado");
    expect(markup).toContain('data-hatch-legend="dia sem custo informado"');
  });

  it("writes the year in the reading of a month of last year", () => {
    const base = onlyFee([]);
    const markup = chart({
      ...base,
      daily: [
        {
          costs: null,
          date: "2025-12-01",
          days: 31,
          netSales: "50.00",
          operatingExpenses: "0.00",
          operatingResult: null,
          salesCount: 1,
          to: "2025-12-31",
          unknownDays: 31,
        },
      ],
      generatedAt: "2026-02-10T15:00:00.000Z",
      granularity: "month",
      period: { from: "2025-12-01", to: "2025-12-31" },
    } as StoredPeriodSummary);
    expect(markup).toContain(
      'data-first-note="dezembro de 2025: 31 de 31 dias sem taxa informada · melhor mês"'
    );
  });

  it("names the best day in the reading of that day only, and no day when nothing sold", () => {
    const notes = (markup: string) =>
      (markup.match(NOTES_ATTRIBUTE)?.[1] ?? "").split("|");
    const sold = notes(chart(october([])));
    expect(sold.filter((note) => note.includes("melhor dia"))).toEqual([
      "melhor dia",
    ]);
    expect(sold[0]).toBe("melhor dia");
    const quiet = october([]);
    const nothing = notes(
      chart({
        ...quiet,
        daily: quiet.daily?.map((day) => ({ ...day, netSales: "0.00" })) ?? [],
      })
    );
    expect(nothing.some((note) => note.includes("melhor"))).toBe(false);
  });

  it("keeps the mark of the best day when the amounts are hidden, and hides the amount of the note", () => {
    const base = october([]);
    const withExpense = {
      ...base,
      daily: base.daily?.map((day, index) =>
        index === 0 ? { ...day, operatingExpenses: "18.00" } : day
      ),
    } as StoredPeriodSummary;
    const first = (markup: string) =>
      markup.match(FIRST_NOTE_ATTRIBUTE)?.[1] ?? "";
    expect(first(chart(withExpense))).toBe(
      "inclui R$ 18,00 de despesas do período · melhor dia"
    );
    hiddenValues.hidden = true;
    try {
      expect(first(chart(withExpense))).toBe(
        "inclui R$ •••• de despesas do período · melhor dia"
      );
    } finally {
      hiddenValues.hidden = false;
    }
  });

  it("marks the best day on a copy that has no costs per day", () => {
    const base = october([]);
    const noCosts = {
      ...base,
      daily: base.daily?.map(({ costs: _costs, ...day }) => day),
    } as StoredPeriodSummary;
    const notes = (markup: string) =>
      (markup.match(NOTES_ATTRIBUTE)?.[1] ?? "").split("|");
    const marked = notes(chart(noCosts));
    expect(marked[0]).toBe("melhor dia");
    expect(marked.filter((note) => note !== "")).toEqual(["melhor dia"]);
  });

  it("names the month in the summary of the drawing of a period by month", () => {
    const base = onlyFee([]);
    const month = (
      date: string,
      to: string,
      days: number,
      unknown: number
    ) => ({
      costs: unknown > 0 ? null : "10.00",
      date,
      days,
      netSales: "50.00",
      operatingExpenses: "0.00",
      operatingResult: unknown > 0 ? null : "40.00",
      salesCount: 1,
      to,
      unknownDays: unknown,
    });
    const markup = chart({
      ...base,
      daily: [
        month("2026-09-01", "2026-09-30", 30, 0),
        month("2026-11-01", "2026-11-07", 7, 1),
      ],
      generatedAt: "2026-11-07T15:00:00.000Z",
      granularity: "month",
      period: { from: "2026-09-01", to: "2026-11-07" },
    } as StoredPeriodSummary);
    expect(drawingLabel(markup)).toContain(
      "novembro: 1 de 7 dias sem taxa informada"
    );
    expect(drawingLabel(markup)).not.toContain("sem custo informado");
    expect(markup).toContain(
      'data-hatch-legend="mês com dia sem taxa informada"'
    );
  });

  it("keeps the cost when an item line has no cost, even if a fee is unknown too", () => {
    const both = onlyFee([3]);
    const row = said({
      ...both,
      quality: { ...both.quality, itemLinesWithUnknownCost: 1 },
    });
    expect(row.match(/sem custo informado/g)).toHaveLength(2);
    expect(row).not.toContain("sem taxa informada");
  });

  it("keeps the cost when no count explains the unknown day", () => {
    const none = october([3]);
    const row = said({
      ...none,
      quality: { ...none.quality, itemLinesWithUnknownCost: 0 },
    });
    expect(row.match(/sem custo informado/g)).toHaveLength(2);
  });
});

describe("the chart without the series of costs (costsSent false)", () => {
  const withoutCosts = () => {
    const base = october([]);
    return {
      ...base,
      daily: base.daily?.map(
        ({ costs: _costs, operatingResult: _result, ...day }) => day
      ),
    } as StoredPeriodSummary;
  };

  it("says the costs per day are not available, in place of the cost line", () => {
    const markup = text(chart(withoutCosts()));
    expect(markup).toContain("Os custos por dia não estão disponíveis agora.");
    expect(markup).not.toContain("Esta cópia guardada");
  });

  it("says the copy has no costs per day when the read comes from the cache", () => {
    const markup = text(
      renderToStaticMarkup(
        <ResultChart source="cache" summary={withoutCosts()} timezone={ZONE} />
      )
    );
    expect(markup).toContain("Esta cópia guardada não tem os custos por dia.");
    expect(markup).not.toContain("não estão disponíveis agora");
  });

  it("writes no note when every day sends its cost", () => {
    const markup = text(chart(october([])));
    expect(markup).not.toContain("Os custos por dia não estão disponíveis");
    expect(markup).not.toContain("Esta cópia guardada");
  });

  describe("a series that sends the cost on some days only", () => {
    const partial = () => {
      const base = october([]);
      return {
        ...base,
        daily: base.daily?.map((day, index) => {
          if (index >= 10) {
            return day;
          }
          const { costs: _costs, operatingResult: _result, ...rest } = day;
          return rest;
        }),
      } as StoredPeriodSummary;
    };

    it("is not a series of costs: the note stands in for the line, as for a copy with none", () => {
      const markup = chart(partial());
      expect(text(markup)).toContain(
        "Os custos por dia não estão disponíveis agora."
      );
      expect(markup).toContain('data-hatch-legend=""');
      expect(markup).not.toContain('data-chart-legend=""');
      expect(markup).not.toMatch(COSTS_TOTAL);
      expect(markup).not.toContain("estimativa incompleta");
      expect(drawingLabel(markup)).not.toContain("e custos");
      expect(markup).not.toContain("Resultado do dia");
    });

    it("says the copy has no costs per day when the read comes from the cache", () => {
      const markup = text(
        renderToStaticMarkup(
          <ResultChart source="cache" summary={partial()} timezone={ZONE} />
        )
      );
      expect(markup).toContain(
        "Esta cópia guardada não tem os custos por dia."
      );
    });

    it("differs from days the server sent as unknown (null): those keep the line, the hatch and no note", () => {
      const markup = chart(october([3, 12]));
      expect(text(markup)).not.toContain(
        "Os custos por dia não estão disponíveis"
      );
      expect(markup).toContain('data-chart-legend=""');
      expect(markup).toContain('data-chart-legend-unknown=""');
      expect(markup).toContain('data-hatch-legend="dia sem custo informado"');
    });
  });
});

describe("the chart with unknown days (AC-9, emenda de 25/10)", () => {
  it("names the cost line in the legend when the drawing keeps it over a mixed series of unknown days and zeros", () => {
    const markup = chart(october(ALL_UNKNOWN));
    expect(markup).toContain('data-label="Custos"');
    expect(markup).toContain('data-chart-legend=""');
    expect(markup).toContain('data-chart-legend-unknown=""');
    expect(costsLegendItem(markup)).not.toContain("invisible");
  });

  it("keeps the cost name out of the legend when every day is a known zero: nothing is drawn", () => {
    const zero = october([]);
    const markup = chart({
      ...zero,
      daily: (zero.daily ?? []).map((day) => ({ ...day, costs: "0.00" })),
    } as StoredPeriodSummary);
    expect(costsLegendItem(markup)).toContain("invisible");
  });

  it("says the count of the days in the note line, with no badge, and writes no total of the costs: never a partial sum", () => {
    const markup = chart(october([3, 12, 21]));
    expect(markup).not.toContain("estimativa incompleta");
    expect(text(markup)).toContain("3 de 25 dias sem custo informado.");
    expect(text(markup)).not.toContain("CustosR$");
    expect(markup).not.toMatch(COSTS_TOTAL);
  });

  it("writes the total of the costs when every day is known", () => {
    expect(chart(october([]))).toMatch(COSTS_TOTAL);
  });

  it("no longer says that the cost line is not drawn", () => {
    expect(chart(october([3]))).not.toContain("A linha de custos não aparece");
  });
});

const NOTE_LINE = /<div class="[^"]*min-h-5\.5[^"]*"[^>]*>/g;
const FIRST_NOTE_ATTRIBUTE = /data-first-note="([^"]*)"/;
const NOTES_ATTRIBUTE = /data-notes="([^"]*)"/;
const BEST_DAY_FOR_READERS = /<p class="sr-only">[^<]*Melhor dia/;
const BEST_DAY_LINE = /<p class="[^"]*min-h-\[1\.125rem\]/;
const TITLE_HEADING = /<h2 class="text-section" id="dashboard-chart-title"/;
const ANY_HEIGHT_RESERVE = /min-h-/;
const NOTE_RESERVE_TOKEN = /(?<![\w:-])min-h-5\.5(?![\w.])/;
const BADGE = /<span[^>]*data-slot="badge"[^>]*>.*?<\/span>/s;
const ANY_BRACKET_RESERVE = /min-h-\[/;

describe("the room the card keeps for its lines (lugar reservado)", () => {
  it("keeps the line of the note in the box, whatever the state, and writes the best day only for the screen reader", () => {
    const complete = chart(october([]));
    const incomplete = chart(october([3]));
    const lines = (markup: string) => markup.match(NOTE_LINE) ?? [];
    expect(lines(complete)).toHaveLength(1);
    expect(lines(incomplete)).toHaveLength(1);
    expect(complete).toMatch(BEST_DAY_FOR_READERS);
    expect(complete).not.toMatch(BEST_DAY_LINE);
  });

  it("has the header of every block: the title and its (i) in the one row of the BlockHeader", () => {
    const markup = chart(october([3]));
    expect(markup).toContain('data-slot="block-header"');
    expect(markup).toMatch(TITLE_HEADING);
  });

  it("keeps no row above the drawing: the legend sits in the header and the box that stands in for the drawing is the plot's", () => {
    const markup = chart(october([3]));
    expect(markup).toContain("data-chart-loading");
    const drawingAt = markup.indexOf("data-chart-loading");
    const panelAt = markup.indexOf('data-slot="card-frame-panel"');
    expect(markup.slice(0, panelAt)).not.toMatch(ANY_BRACKET_RESERVE);
    const panelAbove = markup.slice(panelAt, drawingAt).replace(BADGE, "");
    expect(panelAbove.match(new RegExp(NOTE_RESERVE_TOKEN, "g"))).toHaveLength(
      1
    );
    expect(panelAbove.replace(NOTE_RESERVE_TOKEN, "")).not.toMatch(
      ANY_HEIGHT_RESERVE
    );
    expect(markup).toContain("height:240px");
    const header = markup.slice(
      markup.indexOf('data-slot="block-header"'),
      markup.indexOf('data-slot="card-frame-panel"')
    );
    expect(header).toContain("data-chart-legend");
    expect(header).toContain("Custos");
    expect(header).not.toContain("CMV, taxas e despesas)</li>");
    expect(header).toContain("dia sem custo informado");
    expect(markup.match(/data-chart-legend=""/g)).toHaveLength(1);
  });

  it("draws the costs in the grey of the comparison and the sales in the green of the entity", () => {
    const markup = chart(october([3]));
    expect(markup).toContain('stroke="var(--chart-sales)"');
    expect(markup).toContain('stroke="var(--chart-context)"');
  });

  it("reserves with min-h only: nothing is cut with max-h or a line clamp", () => {
    expect(chart(october([3]))).not.toMatch(CUTS_TEXT);
  });
});

describe("the table of the numbers, invisible and tied to the chart (AC-9, AC-18)", () => {
  const table = (unknown: readonly number[]) =>
    renderToStaticMarkup(
      <NumbersTable
        hasCosts
        id="numbers"
        series={resultSeries(october(unknown).daily ?? [], "2026-10-25")}
        visible={false}
      />
    );

  it("says 'sem custo informado' in the cost and in the result of an unknown day, never R$ 0,00", () => {
    const markup = table([3]);
    const row = markup.match(THIRD_ROW)?.[0];
    expect(row).toBeDefined();
    const said = text(row ?? "");
    expect(said.match(/sem custo informado/g)).toHaveLength(2);
    expect(said).not.toContain("R$ 0,00");
    // the other days keep their amounts
    expect(text(markup)).toContain("R$ 10,00");
  });

  it("keeps the header cell of each row", () => {
    expect(table([3])).toContain('scope="row"');
  });
});

describe("the cost line by run of known days (AC-9)", () => {
  // the stand-in has days 2, 4 and 6 known between unknown ones: three runs of one day
  const markup = renderToStaticMarkup(
    <svg aria-hidden="true">
      <GapSeries
        color="var(--chart-result)"
        dash="4 3"
        mainColor="var(--chart-sales)"
        runs={knownRuns(
          Array.from({ length: 7 }, (_, index) => ({
            label: String(index + 1),
            value: index % 2 === 1 ? 5 : null,
          }))
        )}
      />
    </svg>
  );

  it("draws a known day alone between two unknown ones as a point, never as a line", () => {
    expect(markup.match(/data-chart-lone-day="/g)).toHaveLength(3);
    expect(markup).toContain('data-chart-lone-day="1"');
    expect(markup).toContain('data-chart-lone-day="3"');
    expect(markup).toContain('data-chart-lone-day="5"');
    // a run of one day has no path: `data-chart-run` is only of a run of two days or more
    expect(markup).not.toContain("data-chart-run");
  });

  it("hatches the four unknown days and nothing else", () => {
    expect(markup.match(/data-chart-unknown-day="/g)).toHaveLength(4);
  });

  it("keeps the line of a run of two days or more beside the point of the day alone", () => {
    const mixed = renderToStaticMarkup(
      <svg aria-hidden="true">
        <GapSeries
          color="var(--chart-result)"
          dash="4 3"
          mainColor="var(--chart-sales)"
          runs={[
            { end: 1, start: 1 },
            { end: 5, start: 3 },
          ]}
        />
      </svg>
    );
    expect(mixed).toContain('data-chart-lone-day="1"');
    expect(mixed).toContain('data-chart-run="3-5"');
    expect(mixed.match(/data-chart-run="/g)).toHaveLength(1);
  });
});

describe("the unit of the texts follows the grouping (day for a month, month for a year)", () => {
  /** January to October read on the 25th, as the server sends it above 62 days: one bucket per month, the last one cut at today. */
  const year = (): StoredPeriodSummary => {
    const base = october([]);
    const lastDays = [31, 28, 31, 30, 31, 30, 31, 31, 30, 25];
    const daily = lastDays.map((days, index) => {
      const date = `2026-${String(index + 1).padStart(2, "0")}-01`;
      return {
        costs: `${days * 10}.00`,
        date,
        days,
        netSales: `${days * 50}.00`,
        operatingExpenses: "0.00",
        operatingResult: `${days * 40}.00`,
        salesCount: days,
        to: addDays(date, days - 1),
        unknownDays: 0,
      };
    });
    return {
      ...base,
      daily,
      granularity: "month",
      period: { from: "2026-01-01", to: "2026-10-25" },
    } as StoredPeriodSummary;
  };
  it("says month in the title, the sentence and the result column when the rows are months", () => {
    const markup = chart(year());
    const said = text(markup);
    expect(said).toContain("Vendas × custos por mês");
    expect(said).not.toContain("Vendas × custos por dia");
    expect(
      supportParts(
        resultSeries(year().daily ?? [], "2026-10-25", {
          granularity: "month",
        }),
        year().chain
      ).tail
    ).toContain("é o resultado estimado do mês");

    const table = text(
      renderToStaticMarkup(
        <NumbersTable
          hasCosts
          id="numbers"
          series={resultSeries(year().daily ?? [], "2026-10-25", {
            granularity: "month",
          })}
          visible={false}
        />
      )
    );
    expect(table).toContain("Resultado do mês");
    expect(table).not.toContain("Resultado do dia");
  });

  it("keeps day for a single month", () => {
    const markup = chart(october([]));
    const said = text(markup);
    expect(said).toContain("Vendas × custos por dia");
    expect(support(october([]))).toContain("é o resultado estimado do dia");

    const table = text(
      renderToStaticMarkup(
        <NumbersTable
          hasCosts
          id="numbers"
          series={resultSeries(october([]).daily ?? [], "2026-10-25")}
          visible={false}
        />
      )
    );
    expect(table).toContain("Resultado do dia");
    expect(table).not.toContain("Resultado do mês");
  });
});

describe("the (i) of the title and the caveat said once (AC-7.2 to AC-7.4)", () => {
  const states = [
    ["complete", october([])],
    ["with unknown days", october([3, 12, 21])],
    ["with surcharges", october([], "12.00")],
    ["with no known day", october(ALL_UNKNOWN, "12.00")],
  ] as const;

  for (const [name, summary] of states) {
    it(`${name}: the card says no "lucro líquido" and no "Ver os números", the (i) are the place for it`, () => {
      const said = text(chart(summary));
      expect(said).not.toContain("lucro líquido");
      expect(said).not.toContain("Ver os números");
      expect(said).not.toContain("1 a 31 de outubro");
    });
  }

  it("the note line of an incomplete chart says the days, never the seal of the estimate (the warning of the screen is the one source)", () => {
    expect(text(chart(october([3])))).toContain(
      "1 de 25 dias sem custo informado."
    );
    expect(text(chart(october([3])))).not.toContain("estimativa incompleta");
    expect(text(chart(october([])))).not.toContain("sem custo informado.");
  });

  it("the (i) keeps within 160 characters and two sentences, whatever the days without cost, the surcharges and the period by month", () => {
    for (const unknown of [0, 3, 31]) {
      for (const surcharges of ["0.00", "12.00"]) {
        for (const granularity of ["day", "month"] as const) {
          const summary = october(
            Array.from({ length: unknown }, (_, index) => index + 1),
            surcharges
          );
          const { tail } = supportParts(
            resultSeries(summary.daily ?? [], "2026-10-25", { granularity }),
            summary.chain
          );
          expect(tail?.length ?? 0).toBeLessThanOrEqual(160);
          expect(tail?.match(/\./g)?.length ?? 0).toBeLessThanOrEqual(2);
        }
      }
    }
  });
});

describe("the table when the chart does not open (AC-7.8)", () => {
  const series = resultSeries(
    (october([]).daily ?? []).map((day) =>
      day.date > "2026-10-25" ? { ...day, costs: "10.00" } : day
    ),
    "2026-10-25"
  );
  const render = (visible: boolean) =>
    renderToStaticMarkup(
      <NumbersTable hasCosts id="numbers" series={series} visible={visible} />
    );

  it("is clipped to one pixel when the chart opens and shown when it does not, with the same rows", () => {
    expect(render(false)).toContain('data-chart-data-table="hidden"');
    expect(render(true)).toContain('data-chart-data-table="visible"');
    expect(text(render(false))).toBe(text(render(true)));
  });

  it("closes with what the days after today cost, and never offers a button", () => {
    const said = text(render(false));
    expect(said).toContain("Depois de hoje: despesas R$ 60,00");
    expect(render(false)).not.toContain("<button");
    expect(render(false)).not.toContain("tabindex");
  });
});

describe("the table of five columns on a phone (AC-7.8)", () => {
  const series = resultSeries(october([]).daily ?? [], "2026-10-25");
  const render = (visible: boolean) =>
    renderToStaticMarkup(
      <NumbersTable hasCosts id="numbers" series={series} visible={visible} />
    );

  it("stacks each row as a card with the name of each column beside its value when it is shown", () => {
    const markup = render(true);
    expect(markup).toContain("@max-3xl:grid");
    expect(markup).toContain('data-label="Custos"');
    expect(markup).toContain('data-label="Despesas do período"');
  });

  it("keeps the table layout when it is invisible: only the screen reader reads it", () => {
    const markup = render(false);
    expect(markup).not.toContain("@max-3xl:");
    expect(markup).toContain('data-label="Custos"');
  });

  it("leaves a table of two columns as it is", () => {
    const markup = renderToStaticMarkup(
      <NumbersTable
        hasCosts={false}
        id="numbers"
        series={series}
        visible={true}
      />
    );
    expect(markup).not.toContain("@max-3xl:grid");
  });
});

const DESTRUCTIVE_CELL = /<td[^>]*text-destructive[^>]*data-label="([^"]*)"/;

describe("the result of a day below zero, in the table that is shown", () => {
  const days = (october([]).daily ?? []).map((day) =>
    day.date === "2026-10-03" ? { ...day, operatingResult: "-12.50" } : day
  );
  const markup = (visible: boolean) =>
    renderToStaticMarkup(
      <NumbersTable
        hasCosts
        id="numbers"
        series={resultSeries(days, "2026-10-25")}
        visible={visible}
      />
    );

  it("paints only the cell of the result of that day, also in the card layout", () => {
    const html = markup(true);
    expect(html.match(/text-destructive/g)).toHaveLength(1);
    const cell = html.match(DESTRUCTIVE_CELL);
    expect(cell?.[1]).toBe("Resultado do dia");
    expect(html).toContain("@max-3xl:grid");
  });

  it("does not paint the table when no result is negative", () => {
    expect(
      renderToStaticMarkup(
        <NumbersTable
          hasCosts
          id="numbers"
          series={resultSeries(october([]).daily ?? [], "2026-10-25")}
          visible
        />
      )
    ).not.toContain("text-destructive");
  });
});

describe("the period that has not started", () => {
  const notStarted = () => {
    const summary = october([]);
    return { ...summary, daily: (summary.daily ?? []).slice(25) };
  };
  const EMPTY_STATE = /<div[^>]*data-empty-state=""[^>]*>/;

  it("says it as a bare empty state with role status, the same sentence and no icon", () => {
    const markup = chart(notStarted());
    const box = markup.match(EMPTY_STATE)?.[0] ?? "empty state not found";
    expect(box).toContain('role="status"');
    expect(box).not.toContain("<section");
    expect(markup).toContain(">Este período ainda não começou.</");
    expect(markup).not.toContain('data-variant="icon"');
  });
});
