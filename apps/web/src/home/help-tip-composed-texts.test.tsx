// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResultCardsView, salesCardHelp } from "../dashboard/result-cards";
import type {
  ComparisonDays,
  ComparisonSales,
} from "../dashboard/use-period-summary";
import { KpiCards, type MonthPart } from "./home-kpi-cards";
import { noSalesText } from "./home-kpis";
import { addDays } from "./home-model";
import { RhythmBlock } from "./home-rhythm";
import { rhythmPeriod } from "./home-rhythm-model";
import type { HomeFigures } from "./use-home";
import type { StoredPeriodSummary } from "../lib/period-summary-cache";
import {
  SINGLE_PAYMENT_HELP,
  SPLIT_PAYMENT_HELP,
} from "../sales/sale-split-model";
import { helpTipTextProblem } from "../ui/help-tip-text";

/**
 * The (i) texts put together from parts, read from the screens that build them: the popup is replaced by its text in
 * place, so what is checked against the limit of DESIGN.md is what the person would read.
 */

const hiddenValues = vi.hoisted(() => ({ hidden: false }));

vi.mock("../ui/help-tip", () => ({
  HelpTip: ({ about, children }: { about: string; children: ReactNode }) => (
    <span data-help={about}>{children}</span>
  ),
}));

vi.mock("../ui/charts/on-demand", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../ui/charts/on-demand")>()),
  OnDemandHeatmap: () => null,
  OnDemandSparkline: () => null,
  useHeatmapFailed: () => false,
}));

vi.mock("../lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/hidden-values")>()),
  useHiddenValues: () => [hiddenValues.hidden, () => undefined],
}));

const mounted: (() => void)[] = [];

const ignore = () => undefined;
const NAMES_THE_LINE = /linha/i;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  hiddenValues.hidden = false;
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) {
    unmount();
  }
});

function mount(node: ReactNode): HTMLElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(node));
  mounted.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

function helpOf(host: HTMLElement, about: string): string {
  const found = host.querySelector(`[data-help="${about}"]`);
  if (!found) {
    throw new Error(`no help about ${about}`);
  }
  return found.textContent ?? "";
}

/** Moves the keyboard control of a sparkline, as the arrows do: React listens to the native value. */
function readDay(host: HTMLElement, index: number) {
  const input = host.querySelector<HTMLInputElement>('input[type="range"]');
  if (!input) {
    throw new Error("no day control");
  }
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  act(() => {
    setValue?.call(input, String(index));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

interface Day {
  date: string;
  netSales: string;
  operatingResult: string | null;
  salesCount: number;
}

function days(
  from: string,
  to: string,
  over: (date: string) => Partial<Day> = () => ({})
): Day[] {
  const out: Day[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    out.push({
      date,
      netSales: "20.00",
      operatingResult: "5.00",
      salesCount: 1,
      ...over(date),
    });
  }
  return out;
}

const NOTHING_SOLD = {
  netSales: "0.00",
  operatingResult: "0.00",
  salesCount: 0,
};

const total = (list: readonly Day[], key: "netSales" | "operatingResult") =>
  list.reduce((sum, day) => sum + Number(day[key] ?? 0), 0).toFixed(2);

function summary({
  fee = false,
  from,
  list,
  salesCount,
  to,
}: {
  fee?: boolean;
  from: string;
  list: Day[];
  salesCount?: number;
  to: string;
}): StoredPeriodSummary {
  const count =
    salesCount ?? list.reduce((sum, day) => sum + day.salesCount, 0);
  const unknown = list.some((day) => day.operatingResult === null);
  return {
    cards: {
      marginPercent: "25.00",
      netSales: total(list, "netSales"),
      operatingResult: total(list, "operatingResult"),
      salesCount: count,
      ticket: count > 0 ? "20.00" : null,
    },
    daily: list,
    generatedAt: "2026-10-23T15:00:00.000Z",
    period: { from, to },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 100,
      itemLinesWithUnknownCost: unknown && !fee ? 1 : 0,
      level: "complete",
      processingFeesUnknown: fee ? 1 : 0,
    },
  } as unknown as StoredPeriodSummary;
}

const FRIDAY = "2026-10-23";
/** "seg, 19/10": the longest weekday in words, four days before the Friday above. */
const MONDAY_INDEX = 25;

type Comparison = "compare" | "noAverage" | "noData" | "noSale";

const COMPARISONS: readonly Comparison[] = [
  "compare",
  "noData",
  "noSale",
  "noAverage",
];

/** The days the card of today reads, with the four same weekdays before `target` as the comparison needs them. */
function todayFigures(
  target: string,
  comparison: Comparison,
  quiet: boolean
): HomeFigures {
  const four = [7, 14, 21, 28].map((back) => addDays(target, -back));
  const list = days("2026-09-01", FRIDAY, (date) => {
    if (quiet && date === FRIDAY) {
      return NOTHING_SOLD;
    }
    if (!four.includes(date)) {
      return {};
    }
    if (comparison === "noSale") {
      return NOTHING_SOLD;
    }
    return comparison === "noAverage" ? { netSales: "0.00" } : {};
  }).filter((day) => !(comparison === "noData" && day.date === four[3]));
  const before = list.filter((day) => day.date < "2026-10-01");
  const month = list.filter((day) => day.date >= "2026-10-01");
  return {
    before: summary({ from: "2026-09-01", list: before, to: "2026-09-30" }),
    month: summary({ from: "2026-10-01", list: month, to: "2026-10-31" }),
    today: FRIDAY,
  };
}

function todayHelp(
  comparison: Comparison,
  shape: "otherDay" | "today" | "withoutLine"
): string {
  const other = shape === "otherDay";
  const figures = todayFigures(
    other ? addDays(FRIDAY, -4) : FRIDAY,
    comparison,
    shape === "withoutLine"
  );
  const host = mount(<KpiCards figures={figures} />);
  if (other) {
    readDay(host, MONDAY_INDEX);
  }
  return helpOf(host, "Vendas hoje");
}

const OF_FRIDAYS: Record<Comparison, string> = {
  compare: "Compara com a média das 4 sextas-feiras anteriores.",
  noAverage: "Sem média das 4 sextas-feiras anteriores para comparar.",
  noData: "Sem dados para comparar com a média das 4 sextas-feiras anteriores.",
  noSale: "Sem venda nas 4 sextas-feiras anteriores, não há comparação.",
};

const OF_MONDAYS: Record<Comparison, string> = {
  compare: "Compara com a média das 4 segundas-feiras anteriores.",
  noAverage: "Sem média das 4 segundas-feiras anteriores para comparar.",
  noData:
    "Sem dados para comparar com a média das 4 segundas-feiras anteriores.",
  noSale: "Sem venda nas 4 segundas-feiras anteriores, não há comparação.",
};

const todayCases = () =>
  COMPARISONS.flatMap((comparison) =>
    (["today", "otherDay", "withoutLine"] as const).map((shape) => ({
      comparison,
      shape,
    }))
  );

type Prior = "none" | "sold" | "unsold";

interface PeriodShape {
  /** What the period before is compared with; null for the one case that has none. */
  compared: { from: string; to: string };
  from: string;
  to: string;
  today: string;
}

const OCTOBER: PeriodShape = {
  compared: { from: "2026-09-01", to: "2026-09-30" },
  from: "2026-10-01",
  to: "2026-10-31",
  today: FRIDAY,
};

/** More than a year, and the period before of the same number of days: the longest dates a text takes. */
const OVER_A_YEAR: PeriodShape = {
  compared: { from: "2024-07-01", to: "2025-09-30" },
  from: "2025-10-01",
  to: "2026-12-31",
  today: "2026-12-31",
};

function periodSource(
  shape: PeriodShape,
  {
    list = days(shape.from, shape.today),
    fee = false,
    prior,
    salesCount,
  }: { fee?: boolean; list?: Day[]; prior: Prior; salesCount?: number }
): MonthPart {
  const before = days(
    shape.compared.from,
    shape.compared.to,
    prior === "unsold" ? () => NOTHING_SOLD : undefined
  );
  const comparison =
    prior === "none" ? null : { days: before, period: shape.compared };
  return {
    kind: "period",
    source: {
      comparison: comparison as unknown as ComparisonDays | null,
      kind: "period",
      salesComparison: comparison as ComparisonSales | null,
      summary: summary({
        fee,
        from: shape.from,
        list,
        ...(salesCount === undefined ? {} : { salesCount }),
        to: shape.to,
      }),
      today: shape.today,
    },
  };
}

const MONTH_CARDS = ["Resultado estimado", "Ticket médio"] as const;

function periodHelps(month: MonthPart, sales: string) {
  const host = mount(
    <KpiCards figures={todayFigures(FRIDAY, "compare", false)} month={month} />
  );
  const [result, ticket] = MONTH_CARDS.map((about) => helpOf(host, about));
  return {
    result: result ?? "",
    sales: helpOf(host, sales),
    ticket: ticket ?? "",
  };
}

/** The tiles of the month of the figures (no period chosen), with the month before sold, unsold or not read. */
function monthOfFiguresHelps(prior: Prior) {
  const before =
    prior === "none"
      ? []
      : days(
          "2026-09-01",
          "2026-09-30",
          prior === "unsold" ? () => NOTHING_SOLD : undefined
        );
  const figures = {
    before: summary({ from: "2026-09-01", list: before, to: "2026-09-30" }),
    month: summary({
      from: "2026-10-01",
      list: days("2026-10-01", FRIDAY),
      to: "2026-10-31",
    }),
    today: FRIDAY,
  };
  const host = mount(<KpiCards figures={figures} />);
  return {
    result: helpOf(host, "Resultado estimado"),
    sales: helpOf(host, "Vendas em outubro"),
    ticket: helpOf(host, "Ticket médio"),
  };
}

const SALES_OF_OCTOBER =
  "Vendas líquidas de 1 a 23/10 (linha: acumulado). Compara com 1 a 23/09.";
const RESULT_OF_OCTOBER =
  "Vendas menos custos, taxas e despesas de 1 a 23/10 (linha: acumulado); não é lucro líquido nem caixa.";
const TICKET_OF_OCTOBER =
  "Vendas líquidas divididas pelo número de vendas, de 1 a 23/10 (linha: média acumulada).";

const OCTOBER_TEXTS = {
  none: {
    result: RESULT_OF_OCTOBER,
    sales: "Vendas líquidas de 1 a 23/10 (linha: acumulado).",
    ticket: TICKET_OF_OCTOBER,
  },
  sold: {
    result: `${RESULT_OF_OCTOBER} Compara com 1 a 23/09.`,
    sales: SALES_OF_OCTOBER,
    ticket: `${TICKET_OF_OCTOBER} Compara com 1 a 23/09.`,
  },
  unsold: {
    result: `${RESULT_OF_OCTOBER} Compara com 1 a 23/09.`,
    sales:
      "Vendas líquidas de 1 a 23/10 (linha: acumulado). Sem vendas de 1 a 23/09, não há comparação.",
    ticket: TICKET_OF_OCTOBER,
  },
} as const;

const PRIORS: readonly Prior[] = ["sold", "unsold", "none"];

/** A whole series with no sale, and a copy kept before the series existed, with sales in its cards: no line in either. */
const WITHOUT_LINE = {
  noSale: { list: days("2026-10-01", FRIDAY, () => NOTHING_SOLD) },
  noSeries: { list: [] as Day[], salesCount: 23 },
};

const SALES_OF_A_YEAR =
  "Vendas líquidas de 01/10/2025 a 31/12/2026 (linha: acumulado).";
const RESULT_OF_A_YEAR =
  "Vendas menos custos, taxas e despesas de 01/10/2025 a 31/12/2026 (linha: acumulado); não é lucro líquido nem caixa.";
const TICKET_OF_A_YEAR =
  "Vendas líquidas divididas pelo número de vendas, de 01/10/2025 a 31/12/2026 (linha: média acumulada).";
const AGAINST_A_YEAR = "Compara com 01/07/2024 a 30/09/2025.";

const YEAR_TEXTS = {
  none: {
    result: RESULT_OF_A_YEAR,
    sales: SALES_OF_A_YEAR,
    ticket: TICKET_OF_A_YEAR,
  },
  sold: {
    result: `${RESULT_OF_A_YEAR} ${AGAINST_A_YEAR}`,
    sales: `${SALES_OF_A_YEAR} ${AGAINST_A_YEAR}`,
    ticket: `${TICKET_OF_A_YEAR} ${AGAINST_A_YEAR}`,
  },
  unsold: {
    result: `${RESULT_OF_A_YEAR} ${AGAINST_A_YEAR}`,
    sales: `${SALES_OF_A_YEAR} Sem vendas de 01/07/2024 a 30/09/2025, não há comparação.`,
    ticket: TICKET_OF_A_YEAR,
  },
} as const;

const unknownOn = (date: string) => (day: string) =>
  day === date ? { operatingResult: null } : {};

/** Fifteen months as the server adds them up, with one month that has every day unknown: the longest name and count. */
const MONTHS_WITH_UNKNOWN = Array.from({ length: 15 }, (_, index) => {
  const first = new Date(Date.UTC(2025, 9 + index, 1));
  const last = new Date(Date.UTC(2025, 10 + index, 0));
  const date = first.toISOString().slice(0, 10);
  const unknown = date === "2026-02-01";
  return {
    date,
    days: last.getUTCDate(),
    netSales: "600.00",
    operatingResult: unknown ? null : "150.00",
    salesCount: 30,
    to: last.toISOString().slice(0, 10),
    unknownDays: unknown ? last.getUTCDate() : 0,
  };
});

const INCOMPLETE = [
  {
    missing: "sem custo informado",
    name: "custo, no mês",
    part: () =>
      periodSource(OCTOBER, {
        list: days("2026-10-01", FRIDAY, unknownOn("2026-10-02")),
        prior: "sold",
      }),
    sales: "Vendas em outubro",
  },
  {
    missing: "sem taxa informada",
    name: "taxa, no mês",
    part: () =>
      periodSource(OCTOBER, {
        fee: true,
        list: days("2026-10-01", FRIDAY, unknownOn("2026-10-02")),
        prior: "sold",
      }),
    sales: "Vendas em outubro",
  },
  {
    missing: "sem custo informado",
    name: "custo, um mês inteiro de um período de mais de um ano",
    part: () =>
      periodSource(OVER_A_YEAR, { list: MONTHS_WITH_UNKNOWN, prior: "none" }),
    sales: "Vendas do período",
  },
  {
    missing: "sem taxa informada",
    name: "taxa, um mês inteiro de um período de mais de um ano",
    part: () =>
      periodSource(OVER_A_YEAR, {
        fee: true,
        list: MONTHS_WITH_UNKNOWN,
        prior: "none",
      }),
    sales: "Vendas do período",
  },
];

/** The counts the sales card of the Resultado writes, by what the period holds and the day read on the sparkline. */
function resultSalesHelp({
  count = 8,
  index = null,
  prior = "sold",
  today = FRIDAY,
  list,
}: {
  count?: number;
  index?: number | null;
  list?: Day[];
  prior?: Prior;
  today?: string;
} = {}): string {
  const source = periodSource(OCTOBER, { prior });
  if (source.kind !== "period") {
    throw new Error("a period source");
  }
  const host = mount(
    <ResultCardsView
      comparison={source.source.comparison}
      index={index}
      onIndex={ignore}
      onOpenSales={null}
      salesComparison={source.source.salesComparison}
      summary={summary({
        from: "2026-10-01",
        list: list ?? days("2026-10-01", FRIDAY),
        salesCount: count,
        to: "2026-10-31",
      })}
      today={today}
    />
  );
  return helpOf(host, "Vendas em outubro");
}

const resultCounts = () => ({
  "1 venda": resultSalesHelp({ count: 1 }),
  "8 vendas": resultSalesHelp(),
  "12.345 vendas": resultSalesHelp({ count: 12_345 }),
  "nenhuma venda ainda": resultSalesHelp({
    count: 0,
    list: WITHOUT_LINE.noSale.list,
  }),
  "sem vendas": resultSalesHelp({
    index: 0,
    list: days("2026-10-01", FRIDAY, (date) =>
      date === "2026-10-01" ? NOTHING_SOLD : {}
    ),
  }),
  "sem vendas no período": resultSalesHelp({
    count: 0,
    list: days("2026-10-01", "2026-10-31", () => NOTHING_SOLD),
    today: "2026-11-05",
  }),
  // the Resultado does not write these two today; its composition still has to hold them
  "só devoluções até agora": salesCardHelp(
    "Vendas líquidas de 1 a 23/10. Compara com 1 a 23/09.",
    noSalesText(true, true, false)
  ),
  "só devoluções no período": salesCardHelp(
    "Vendas líquidas de 1 a 23/10. Compara com 1 a 23/09.",
    noSalesText(false, true, false)
  ),
});

function rhythmHelpOf(sold: readonly string[]): string {
  const { from, to } = rhythmPeriod(FRIDAY);
  const net: string[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    net.push("0.00");
  }
  const daily = days("2026-10-01", FRIDAY, (date) => {
    const amount = sold[Number(date.slice(8)) - 1];
    return amount ? { netSales: amount } : NOTHING_SOLD;
  });
  const host = mount(
    <RhythmBlock
      figures={{ month: { daily }, today: FRIDAY } as unknown as HomeFigures}
      onRetry={ignore}
      source={{
        data: { count: net.map(() => 0), from, net },
        status: "copy",
      }}
    />
  );
  return helpOf(host, "Ritmo de vendas");
}

const RHYTHM_START =
  "Um quadrado por dia nas últimas 26 semanas; mais escuro, mais venda. Vazio: sem venda";

const four = (amount: string) => [amount, amount, amount, amount];

const RHYTHM_CASES = [
  { hidden: false, name: "sem venda", ranges: "", sold: [] as string[] },
  {
    hidden: false,
    name: "com venda",
    ranges: " · até R$ 35,00 · até R$ 80,50 · até R$ 160,00 · acima",
    sold: ["10.00", "35.00", "80.50", "160.00"],
  },
  {
    hidden: false,
    name: "milhares",
    ranges: " · até R$ 1.234,56 · até R$ 2.345,67 · até R$ 3.456,78 · acima",
    sold: ["10.00", "1234.56", "2345.67", "3456.78"],
  },
  {
    hidden: false,
    name: "999.999,99 nas três",
    ranges:
      " · até R$ 999.999,99 · até R$ 999.999,99 · até R$ 999.999,99 · acima",
    sold: four("999999.99"),
  },
  {
    hidden: false,
    name: "9.999.999,99 nas três",
    ranges:
      " · até R$ 9.999.999,99 · até R$ 9.999.999,99 · até R$ 9.999.999,99 · acima",
    sold: four("9999999.99"),
  },
  {
    hidden: true,
    name: "valores escondidos",
    ranges: " · até R$ •••• · até R$ •••• · até R$ •••• · acima",
    sold: four("9999999.99"),
  },
] as const;

/** Intl writes a no-break space after "R$": the expected texts are typed with a plain one. */
const plain = (text: string) => text.replaceAll("\u00a0", " ");

describe("ajuda de Vendas hoje", () => {
  it.each(todayCases())(
    "cabe no limite: $comparison, $shape",
    ({ comparison, shape }) => {
      expect(helpTipTextProblem(todayHelp(comparison, shape))).toBeNull();
    }
  );

  it.each(COMPARISONS)("diz o texto do corte: %s", (comparison) => {
    expect(todayHelp(comparison, "today")).toBe(
      `Vendas líquidas de hoje (linha: últimos 30 dias). ${OF_FRIDAYS[comparison]}`
    );
    expect(todayHelp(comparison, "otherDay")).toBe(
      `Vendas líquidas de seg, 19/10 (linha: últimos 30 dias). ${OF_MONDAYS[comparison]}`
    );
  });

  it.each(COMPARISONS)(
    "sem a linha desenhada não fala de linha: %s",
    (comparison) => {
      expect(todayHelp(comparison, "withoutLine")).toBe(
        `Vendas líquidas de hoje. ${OF_FRIDAYS[comparison]}`
      );
    }
  );
});

describe("ajuda dos três cartões do período no Início", () => {
  it.each(PRIORS)("diz o texto do corte: período anterior %s", (prior) => {
    expect(
      periodHelps(periodSource(OCTOBER, { prior }), "Vendas em outubro")
    ).toEqual(OCTOBER_TEXTS[prior]);
  });

  it.each(PRIORS)("o mês dos números diz o mesmo: anterior %s", (prior) => {
    const helps = monthOfFiguresHelps(prior);
    expect(helps).toEqual(OCTOBER_TEXTS[prior]);
    for (const text of Object.values(helps)) {
      expect(helpTipTextProblem(text)).toBeNull();
    }
  });

  it.each(PRIORS)("cabe no limite: anterior %s", (prior) => {
    const helps = periodHelps(
      periodSource(OCTOBER, { prior }),
      "Vendas em outubro"
    );
    for (const text of Object.values(helps)) {
      expect(helpTipTextProblem(text)).toBeNull();
    }
  });

  it.each(PRIORS)(
    "cabe no limite num período de mais de um ano: %s",
    (prior) => {
      const helps = periodHelps(
        periodSource(OVER_A_YEAR, { prior }),
        "Vendas do período"
      );
      expect(helps).toEqual(YEAR_TEXTS[prior]);
      for (const text of Object.values(helps)) {
        expect(helpTipTextProblem(text)).toBeNull();
      }
    }
  );

  it.each(Object.entries(WITHOUT_LINE))(
    "sem a linha desenhada não fala de linha: %s",
    (_name, shape) => {
      for (const prior of PRIORS) {
        const helps = periodHelps(
          periodSource(OCTOBER, { ...shape, prior }),
          "Vendas em outubro"
        );
        for (const text of Object.values(helps)) {
          expect(text).not.toMatch(NAMES_THE_LINE);
          expect(helpTipTextProblem(text)).toBeNull();
        }
      }
    }
  );

  it.each(INCOMPLETE)(
    "Resultado incompleto cabe no limite: $name",
    ({ missing, part, sales }) => {
      const { result } = periodHelps(part(), sales);
      expect(result).toContain("não é lucro líquido nem caixa");
      expect(result).toContain(` ainda ${missing}.`);
      expect(result).not.toMatch(NAMES_THE_LINE);
      expect(helpTipTextProblem(result)).toBeNull();
    }
  );
});

describe("ajuda de Pagamento na Venda", () => {
  it("diz o texto do corte e cabe no limite, com um pagamento e dividido", () => {
    expect(SINGLE_PAYMENT_HELP).toBe(
      "Um pagamento no valor total; para receber de dois jeitos, use Dividir pagamento. O método não comprova o recebimento."
    );
    expect(SPLIT_PAYMENT_HELP).toBe(
      "Cada parte tem método, valor e forma de receber; as duas somam o total. O método não comprova o recebimento."
    );
    expect(helpTipTextProblem(SINGLE_PAYMENT_HELP)).toBeNull();
    expect(helpTipTextProblem(SPLIT_PAYMENT_HELP)).toBeNull();
  });
});

describe("ajuda do cartão de vendas do Resultado", () => {
  it("cabe no limite com as oito contagens", () => {
    const problems = Object.entries(resultCounts()).map(([count, text]) => [
      count,
      helpTipTextProblem(text),
    ]);
    expect(problems).toEqual(
      Object.keys(resultCounts()).map((count) => [count, null])
    );
  });

  it("leva cada contagem entre parênteses na primeira frase", () => {
    for (const [count, text] of Object.entries(resultCounts())) {
      expect(text, count).toContain(` (${count}).`);
    }
  });

  it("diz o texto do corte com, sem e contra um anterior sem venda", () => {
    expect(resultSalesHelp({ prior: "sold" })).toBe(
      "Vendas líquidas de 1 a 23/10 (8 vendas). Compara com 1 a 23/09."
    );
    expect(resultSalesHelp({ prior: "unsold" })).toBe(
      "Vendas líquidas de 1 a 23/10 (8 vendas). Sem vendas de 1 a 23/09, não há comparação."
    );
    expect(resultSalesHelp({ prior: "none" })).toBe(
      "Vendas líquidas de 1 a 23/10 (8 vendas)."
    );
  });
});

describe("ajuda do Ritmo de vendas", () => {
  it.each(RHYTHM_CASES)(
    "diz o texto do corte e cabe no limite: $name",
    ({ hidden, ranges, sold }) => {
      hiddenValues.hidden = hidden;
      const text = rhythmHelpOf(sold);
      expect(plain(text)).toBe(`${RHYTHM_START}${ranges}`);
      expect(helpTipTextProblem(text)).toBeNull();
    }
  );
});
