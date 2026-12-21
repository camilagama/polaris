import { Money } from "@polaris/domain/money/money";
import { shortDate } from "../home/home-model";
import {
  formatBrlAmount,
  formatCalendarDate,
  formatQuantity,
} from "../lib/format";
import { MASKED_MONEY, MASKED_SPOKEN } from "../lib/hidden-values";
import { monthAbbreviation, monthName } from "../lib/month-names";
import {
  cogsCoverageOf,
  type StoredDay,
  type StoredPeriodSummary,
} from "../lib/period-summary-cache";
import type { PeriodChain, PeriodQuality } from "./dashboard-model";
import {
  type MissingDays,
  type MissingInput,
  missingDaysText,
  missingInformed,
  monthLabel,
  singleUnknownMonth,
} from "./missing-input";
import { lastOfMonth } from "./result-period";

/**
 * The series of the Resultado chart and its table (corte resultado-v2, AC-5 to AC-12): the days up to the store's today,
 * the days after it kept apart, the rule that a day with an unknown cost is hatched and breaks the cost line only on
 * itself (AC-9: never a zero, never a partial sum as the total), the months of the long periods as the server adds
 * them up (AC-7), the parts of the cost and the sentences that depend on what is drawn. Money is added in exact cents
 * (`Money`); the numbers given to a drawing are only for the drawing.
 */

const ZERO = Money.fromMinorUnits(0n);

/** A point of the chart and a row of the table: a day, or a month once the period is long. */
export interface ResultRow {
  /** The cost of the row: money, unknown (`null`) or not sent (`undefined`, an older server or copy). */
  costs: string | null | undefined;
  /**
   * The expenses without a sale that fell on the day or the month (the server's `operatingExpenses`, also on a day
   * with sales), or null when there is none, or when the day cannot say (an older server or copy that sends no
   * `operatingExpenses`, where only a day with no sale is known: everything it costs is one, AC-8).
   */
  expenses: string | null;
  /** The date of a day, the month ("2026-01") of a group. */
  key: string;
  /** The text on the x axis: "18/10", or "jan". */
  label: string;
  netSales: string;
  operatingResult: string | null | undefined;
  salesCount: number;
  /** The text in the first column of the table: "18/10/2026", "janeiro de 2026", or "março de 2026, de 15 a 31". */
  tableLabel: string;
  /** A month only: how many of its days have an unknown cost, and how many days it has (AC-9). */
  unknownDays?: { total: number; unknown: number };
}

const cents = (amount: string): bigint => Money.from(amount).minorUnits;

/** The number a drawing gets from an exact text: cents to reais. Only for the drawing. */
export function chartNumber(amount: string): number {
  return Number(cents(amount)) / 100;
}

/** A value of the y axis with no unit (the unit goes once, on the top line): "500", "1.250", "12,5 mil", "1 mi". */
export function axisMoney(value: number): string {
  const decimal = (amount: number) =>
    String(Math.round(amount * 100) / 100).replace(".", ",");
  if (value >= 999_950) {
    return `${decimal(value / 1_000_000)} mi`;
  }
  if (value >= 9999.5) {
    return `${decimal(value / 1000)} mil`;
  }
  return value >= 1000 ? formatQuantity(Math.round(value)) : decimal(value);
}

/** The exact text of a value of the drawing, for the reading of the day. */
export function moneyText(value: number): string {
  return formatBrlAmount((Math.round(value * 100) / 100).toFixed(2));
}

const maskedValue = (): string => MASKED_MONEY;
const spokenMasked = (): string => MASKED_SPOKEN;
const noAxis = (): string => "";

/**
 * The three formats a money chart takes. Hidden values draw no axis and say neither the amount nor the currency; the
 * functions are module constants so the chart gets the same identities on every render.
 */
export function chartMoneyFormats(hidden: boolean): {
  formatAxis: (value: number) => string;
  formatSpoken: (value: number) => string;
  formatValue: (value: number) => string;
} {
  return hidden
    ? {
        formatAxis: noAxis,
        formatSpoken: spokenMasked,
        formatValue: maskedValue,
      }
    : {
        formatAxis: axisMoney,
        formatSpoken: moneyText,
        formatValue: moneyText,
      };
}

/**
 * True when the cost line and the result of the day can be drawn: every day of the period has both, as money. One day
 * with an unknown cost (`null`), or a server or a copy that sends none (`undefined`), draws neither, and the screen
 * never adds the costs that are known as if they were the total (AC-9).
 */
export function costsKnown(days: readonly StoredDay[]): boolean {
  return (
    days.length > 0 &&
    days.every(
      (day) =>
        typeof day.costs === "string" && typeof day.operatingResult === "string"
    )
  );
}

/** A day the server could not know the cost of: both fields `null` (AC-8), or either one. */
function isUnknownDay(day: StoredDay): boolean {
  return day.costs === null || day.operatingResult === null;
}

/**
 * True when every day says its cost, known (money) or unknown (`null`): a server or a copy that sends none
 * (`undefined`) has no cost series at all, which is not the same as an unknown one.
 */
export function costsSent(days: readonly StoredDay[]): boolean {
  return (
    days.length > 0 &&
    days.every(
      (day) => day.costs !== undefined && day.operatingResult !== undefined
    )
  );
}

/** The expenses without a sale of a day: the server's figure when it sends one, else what a day with no sale costs. */
function dayExpenses(day: StoredDay): string | null {
  if (typeof day.operatingExpenses === "string") {
    return cents(day.operatingExpenses) > 0n ? day.operatingExpenses : null;
  }
  return day.salesCount === 0 &&
    typeof day.costs === "string" &&
    cents(day.costs) > 0n
    ? day.costs
    : null;
}

function dayRow(day: StoredDay): ResultRow {
  const expenses = dayExpenses(day);
  return {
    costs: day.costs,
    expenses,
    key: day.date,
    label: shortDate(day.date),
    netSales: day.netSales,
    operatingResult: day.operatingResult,
    salesCount: day.salesCount,
    tableLabel: formatCalendarDate(day.date),
  };
}

/**
 * The name of a month in the table (AC-7): "janeiro de 2026" for the whole month, and the days it has when the period
 * or today cuts it ("março de 2026, de 15 a 31"), so that a part of a month never reads as all of it.
 */
function monthTableLabel(from: string, to: string): string {
  const name = `${monthName(from)} de ${from.slice(0, 4)}`;
  const whole = from.endsWith("-01") && to === lastOfMonth(from);
  if (whole) {
    return name;
  }
  const first = Number(from.slice(8, 10));
  const last = Number(to.slice(8, 10));
  return first === last
    ? `${name}, dia ${first}`
    : `${name}, de ${first} a ${last}`;
}

/**
 * A month as the server adds it up (`granularity` "month", AC-7): the sums of its days, the cost and the result null
 * when one of its days is unknown, its first and last days and how many of them are unknown.
 */
function monthRow(month: StoredDay): ResultRow {
  const days = month.days ?? 0;
  return {
    costs: month.costs,
    expenses: dayExpenses(month),
    key: month.date.slice(0, 7),
    label: monthAbbreviation(month.date),
    netSales: month.netSales,
    operatingResult: month.operatingResult,
    salesCount: month.salesCount,
    tableLabel: monthTableLabel(month.date, month.to ?? month.date),
    ...(month.unknownDays === undefined
      ? {}
      : { unknownDays: { total: days, unknown: month.unknownDays } }),
  };
}

export interface ResultSeries {
  /** The expenses of the days after today as one sum, when there are some and the costs are known (AC-10). */
  afterToday: string | null;
  /**
   * The cost line is drawn: every day says its cost (`costsSent`) and at least one row up to today is known. The rows
   * with an unknown cost are hatched and break the line (AC-9).
   */
  costsDrawn: boolean;
  /** Every day says its cost, known or unknown: the table has the cost columns. */
  costsSent: boolean;
  /** True when the rows are months. */
  grouped: boolean;
  /** The days up to today (or the months made of them): what is drawn and what the table lists. */
  rows: ResultRow[];
  /**
   * How many days up to today there are, and how many of them have an unknown cost ("3 de 25 dias"); in a period by
   * month whose unknown days are all in one month, the days of that month and its name ("novembro: 1 de 7 dias").
   */
  days: { month: string | null; total: number; unknown: number };
  /** What the unknown days lack: the cost, or only the fee (`missingInputOf` of the period's quality). */
  missing: MissingInput;
}

/** The shape of the summary's series: by date (no `granularity`), or by month with the days after today apart. */
interface SeriesShape {
  afterToday?: StoredDay | undefined;
  granularity?: StoredPeriodSummary["granularity"] | undefined;
  missing?: MissingInput | undefined;
}

/**
 * The series of the screen from the server's days: every date of the period comes, and the client cuts it at the
 * store's today (AC-6, AC-10): a day to come is never drawn as zero, and what the days to come cost is kept for the
 * line "Depois de hoje" of the table, so that the table adds up to the total of the cards. Above 62 days the server
 * sends months instead (`granularity` "month", `monthlySeries`).
 */
export function resultSeries(
  daily: readonly StoredDay[],
  today: string,
  shape: SeriesShape = {}
): ResultSeries {
  const missing = shape.missing ?? "cost";
  if (shape.granularity === "month") {
    return monthlySeries(daily, today, shape.afterToday, missing);
  }
  const sent = costsSent(daily);
  const upToToday = daily.filter((day) => day.date <= today);
  const toCome = daily.filter((day) => day.date > today);
  const rows = upToToday.map(dayRow);
  // what the days to come cost is summed only when every day of the period is known: never a partial sum (AC-9)
  const known = costsKnown(daily);
  const total = known
    ? toCome.reduce(
        (sum, day) => sum.add(Money.from(day.costs as string)),
        ZERO
      )
    : ZERO;
  return {
    afterToday:
      known && toCome.length > 0 && total.minorUnits > 0n
        ? total.toString()
        : null,
    costsDrawn: sent && rows.some((row) => typeof row.costs === "string"),
    costsSent: sent,
    days: {
      month: null,
      total: upToToday.length,
      unknown: sent ? upToToday.filter(isUnknownDay).length : 0,
    },
    grouped: false,
    missing,
    rows,
  };
}

/**
 * The months as the server sends them (AC-7): they already end at the store's today, the days after it come apart
 * (`afterToday`), and the client only drops a month that would start after today (AC-6). What the days after today
 * cost closes the table only when every month and those days are known (AC-9, AC-10); the days with an unknown cost are
 * the sum of each month's (AC-11).
 */
function monthlySeries(
  months: readonly StoredDay[],
  today: string,
  later: StoredDay | undefined,
  missing: MissingInput
): ResultSeries {
  const upToToday = months.filter((month) => month.date <= today);
  const all = later ? [...months, later] : months;
  const sent = costsSent(all);
  const rows = upToToday.map(monthRow);
  const laterCost =
    later && costsKnown(all) && typeof later.costs === "string"
      ? later.costs
      : null;
  const ofOneMonth = sent
    ? singleUnknownMonth(upToToday, today.slice(0, 4))
    : null;
  return {
    afterToday: laterCost !== null && cents(laterCost) > 0n ? laterCost : null,
    costsDrawn: sent && rows.some((row) => typeof row.costs === "string"),
    costsSent: sent,
    days: ofOneMonth ?? {
      month: null,
      total: upToToday.reduce((sum, month) => sum + (month.days ?? 0), 0),
      unknown: sent
        ? upToToday.reduce((sum, month) => sum + (month.unknownDays ?? 0), 0)
        : 0,
    },
    grouped: true,
    missing,
    rows,
  };
}

/**
 * True when some row sold, returned or cost anything, or has a cost the server could not know (a hatched day is
 * something to show): otherwise the screen says "Sem vendas" and draws no line (AC-6).
 */
export function hasAnyValue(
  rows: readonly ResultRow[],
  costsDrawn: boolean
): boolean {
  return rows.some(
    (row) =>
      cents(row.netSales) !== 0n ||
      row.costs === null ||
      (costsDrawn && typeof row.costs === "string" && cents(row.costs) !== 0n)
  );
}

/**
 * The cost line as the drawing gets it: the cost of each row in reais, or `null` for a row whose cost is unknown (or
 * not sent). Never a zero in place of an unknown cost (AC-9): the chart breaks
 * the line on a `null` and hatches the row.
 */
export function costSeries(rows: readonly ResultRow[]): (number | null)[] {
  return rows.map((row) =>
    typeof row.costs === "string" ? chartNumber(row.costs) : null
  );
}

/** "3 de 25 dias sem custo informado" (AC-11); "novembro: 1 de 7 dias sem taxa informada" for the days of one month. */
export function unknownDaysCount(
  missing: MissingDays,
  opensSentence = false
): string {
  return missingDaysText(missing, "informed", opensSentence);
}

/** The row with the highest net sales (the first when two tie), or null when no row sold anything (AC-5). */
export function bestRow(rows: readonly ResultRow[]): ResultRow | null {
  let best: ResultRow | null = null;
  for (const row of rows) {
    const value = cents(row.netSales);
    if (value > 0n && (best === null || value > cents(best.netSales))) {
      best = row;
    }
  }
  return best;
}

/** "Melhor dia: 18/10, R$ 1.840,00"; for months, "Melhor mês: janeiro, R$ 9.100,00". Null when nothing sold. */
export function bestRowText(series: ResultSeries): string | null {
  const best = bestRow(series.rows);
  if (!best) {
    return null;
  }
  const amount = formatBrlAmount(best.netSales);
  return series.grouped
    ? `Melhor mês: ${monthName(best.key)}, ${amount}`
    : `Melhor dia: ${best.label}, ${amount}`;
}

/** "melhor dia" (or "melhor mês") for the row `bestRow` picks, null for every other row and for a period that sold nothing. */
export function bestMark(
  series: Pick<ResultSeries, "grouped" | "rows">,
  index: number
): string | null {
  const best = bestRow(series.rows);
  if (!best || series.rows[index] !== best) {
    return null;
  }
  return series.grouped ? "melhor mês" : "melhor dia";
}

/**
 * The third part of the reading of a day or a month (AC-11): the expenses without a sale that fell on it, and, for a
 * month with days of unknown cost, how many of its days those are, with the month's name (AC-9: never a cost of zero).
 */
export function readingNote(
  row: ResultRow | undefined,
  missing: MissingInput,
  thisYear: string
): string | null {
  const parts = [
    row?.unknownDays && row.unknownDays.unknown > 0
      ? unknownDaysCount({
          input: missing,
          month: monthLabel(row.key, thisYear),
          ...row.unknownDays,
        })
      : null,
    row?.expenses
      ? `inclui ${formatBrlAmount(row.expenses)} de despesas do período`
      : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** What the table says in the cost column of a row: the amount, or "sem custo" (or "sem taxa") for a day the server could not know. */
export function costText(
  value: string | null | undefined,
  missing: MissingInput
): string {
  return typeof value === "string"
    ? formatBrlAmount(value)
    : missingInformed(missing);
}

/**
 * True when the cards carry commercial surcharges (surcharge, freight, payment surcharge): they are in the result of
 * the day and not in the cost, so the two lines no longer differ by exactly the result (AC-11).
 */
export function hasSurcharges(chain: PeriodChain): boolean {
  return cents(chain.commercialSurcharges) !== 0n;
}

const COMPETENCE = "Despesas do período entram no dia da competência.";
const COSTS_ARE =
  "Custos: CMV e taxas no dia da venda; despesas sem venda, na competência.";
const EQUALITY = "A diferença entre as duas linhas é o resultado estimado do";
const SURCHARGED =
  "Com acréscimos nas vendas, a diferença entre as linhas não é o resultado do";

/**
 * The sentences around the chart (AC-11): the count of days with no cost, written in sight above the drawing, and the
 * tail, the text of the one (i) of the title (at most two sentences and 160 characters, at every period): what the
 * costs are, and what the two lines are. The equality "the difference between the lines is the result" holds only when
 * the period has no commercial surcharge (a surcharge is in the result and not in the cost), and, with hatched days,
 * only on the days without the hatch; with a surcharge the line says the difference between the lines is not the
 * result. With no known day there is no line to compare, and the tail says only what an expense is counted on. No (i)
 * when the costs are not sent at all. The dates and "cópia guardada" are on the period button and in the line of the
 * copy, not in the (i).
 */
export function supportParts(
  series: Pick<
    ResultSeries,
    "costsDrawn" | "costsSent" | "days" | "grouped" | "missing"
  >,
  chain: PeriodChain
): { count: string | null; tail: string | null } {
  if (!series.costsSent) {
    return { count: null, tail: null };
  }
  const { unknown } = series.days;
  const [unit, units] = series.grouped ? ["mês", "meses"] : ["dia", "dias"];
  const equality = hasSurcharges(chain)
    ? `${SURCHARGED} ${unit}.`
    : `${EQUALITY} ${unit}${unknown > 0 ? ` nos ${units} sem hachura` : ""}.`;
  const tail = `${COSTS_ARE} ${equality}`;
  if (unknown === 0) {
    return { count: null, tail: series.costsDrawn ? tail : null };
  }
  return {
    count: `${unknownDaysCount({ ...series.days, input: series.missing }, true)}.`,
    tail: series.costsDrawn ? tail : COMPETENCE,
  };
}

export type CostPartId = "expenses" | "fees" | "goods";

export interface CostPart {
  id: CostPartId;
  /** True when something that belongs to the part was left out because it was unknown (AC-12): "incompleto". */
  incomplete: boolean;
  label: string;
  /** The exact amount, BRL text; null for the cost of goods when none of it is known (`cogsCoverageOf` is "none"). */
  value: string | null;
}

export interface CostParts {
  parts: CostPart[];
  /**
   * The cost of the period: the sum of the parts, which is the sum of the `costs` of the days (AC-8). Null when no cost
   * of the goods is known: the server's zero there is a lack of data, and the other parts are not the whole cost.
   */
  total: string | null;
}

/**
 * The cost of the period in its three parts (AC-12): the cost of goods, the fees (processing and anticipation) and the
 * expenses (linked to a sale, and without a sale). The parts add up to `total`, which is what the days' `costs` add up
 * to; a part with an unknown input says so and the bar never pretends to be whole. With no cost of the goods known the
 * goods and the total are null: the fees and the expenses keep their values.
 */
export function costParts(
  chain: PeriodChain,
  quality: PeriodQuality
): CostParts {
  const add = (...amounts: string[]) =>
    amounts.reduce((sum, amount) => sum.add(Money.from(amount)), ZERO);
  const goods = add(chain.cogs);
  const fees = add(chain.processingFees, chain.anticipationFees);
  const expenses = add(chain.linkedExpenses, chain.operatingExpenses);
  const noKnownCost = cogsCoverageOf(quality) === "none";
  return {
    parts: [
      {
        id: "goods",
        incomplete: quality.itemLinesWithUnknownCost > 0,
        label: "Mercadorias",
        value: noKnownCost ? null : goods.toString(),
      },
      {
        id: "fees",
        incomplete:
          quality.processingFeesUnknown > 0 ||
          quality.anticipationFeesUnknown > 0,
        label: "Taxas",
        value: fees.toString(),
      },
      {
        id: "expenses",
        incomplete: false,
        label: "Despesas",
        value: expenses.toString(),
      },
    ],
    total: noKnownCost ? null : goods.add(fees).add(expenses).toString(),
  };
}
