import type { GoalReadModel, PeriodSummaryReadModel } from "@polaris/contracts";
import { hasCapabilityForRole } from "@polaris/domain/authorization/capabilities";
import { divideHalfUp } from "@polaris/domain/economics/period-summary";
import {
  addCalendarDays,
  firstOfMonth as firstOfMonthOf,
  lastOfMonth,
} from "@polaris/domain/inventory/calendar-date";
import { Money } from "@polaris/domain/money/money";
import {
  formatGoalValue,
  goalPercentTenths,
  groupGoals,
} from "../dashboard/goal-model";
import { capitalizeFirst } from "../lib/capitalize-first";
import { quantityText } from "../lib/count-text";
import {
  calendarDayInTimezone,
  clockPartsInTimezone,
  daysBetween,
} from "../lib/dates";
import { formatBrlAmount, formatQuantity } from "../lib/format";
import { monthName } from "../lib/month-names";

/**
 * Pure rules of the Início: which periods it reads, what "today" is, the line under
 * the title, the series of the chart, which goal the card shows, the lines of "Precisa de atenção" and the checklist
 * of a store with no sale (the KPI cards are in home-kpis.ts). Every figure is the server's; money is added in
 * exact cents (`Money`), never as a float, and the numbers given to a drawing are only for the drawing.
 */

export interface Period {
  from: string;
  to: string;
}

/** What the Início reads of a day: the costs of the day are the Resultado's. */
type Daily = Pick<
  PeriodSummaryReadModel["daily"][number],
  "date" | "netSales" | "salesCount"
>[];

const DAY = 86_400_000;

/** How many days the "Vendas hoje" sparkline draws and the Início reads before the month, counting today. */
export const TODAY_LINE_DAYS = 30;

export function utcDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

export const addDays = addCalendarDays;

export const firstOfMonth = firstOfMonthOf;

/**
 * A, the month of `today` from its first to its last day (the same read as the Resultado, rotulado com o nome do
 * mês, AC-6), and B, the days before it that the comparison and the `TODAY_LINE_DAYS` days need: from the first day of
 * the previous month, or from the first day of the `TODAY_LINE_DAYS` window that ends today when that is earlier, to
 * the eve of the first day (§ 2.4).
 */
export function homePeriods(today: string): { before: Period; month: Period } {
  const first = firstOfMonth(today);
  const eve = addDays(first, -1);
  const previousFirst = firstOfMonth(eve);
  const thirtyDays = addDays(today, -(TODAY_LINE_DAYS - 1));
  return {
    before: {
      from: thirtyDays < previousFirst ? thirtyDays : previousFirst,
      to: eve,
    },
    month: { from: first, to: lastOfMonth(today) },
  };
}

/** The store's today: the date of the server's clock (`generatedAt`) in the store's time zone, never the device's. */
export function storeToday(
  generatedAt: string,
  timezone: string | null
): string {
  return calendarDayInTimezone(new Date(generatedAt), timezone);
}

/**
 * Milliseconds from `now` to the next midnight in the store's time zone (plus a second, so the read after it is
 * already in the new day). `now` is the server's clock as the device estimates it (`generatedAt` plus what passed
 * since the answer), so a device on the wrong time or in another zone does not move the turn of the day.
 */
export function msUntilNextMidnight(
  now: number,
  timezone: string | null
): number {
  const parts = (zone: string | undefined) => {
    const found: Record<string, number> = {};
    for (const part of new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hourCycle: "h23",
      minute: "2-digit",
      second: "2-digit",
      timeZone: zone,
    }).formatToParts(new Date(now))) {
      found[part.type] = Number(part.value);
    }
    return found;
  };
  let found: Record<string, number>;
  try {
    found = parts(timezone ?? undefined);
  } catch {
    found = parts(undefined);
  }
  const elapsed =
    (Number(found.hour) * 3600 +
      Number(found.minute) * 60 +
      Number(found.second)) *
      1000 +
    (now % 1000);
  return DAY - elapsed + 1000;
}

/** Re-reading when the tab comes back is limited to once every 5 min (§ 5.1): the hour of the read is in the title and "Atualizar" is on the screen. */
export const FOCUS_REFRESH_MS = 5 * 60_000;

export function shouldRefreshOnReturn(
  lastReadAt: number,
  now: number
): boolean {
  return now - lastReadAt >= FOCUS_REFRESH_MS;
}

/** The exact sum of the net sales of some days, as BRL text. */
export function sumNetSales(series: Daily): string {
  return series
    .reduce(
      (total, entry) => total.add(Money.from(entry.netSales)),
      Money.fromMinorUnits(0n)
    )
    .toString();
}

/** The number given to a drawing: cents to reais. Only for the drawing; what is written comes from the text. */
export function chartValue(netSales: string): number {
  return Number(Money.from(netSales).minorUnits) / 100;
}

/** "18/10" for "2026-10-18". */
export function shortDate(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

/** "Outubro": the title of the Mês, the name of the month and never "até hoje" (AC-6). */
export function monthTitle(day: string): string {
  return capitalizeFirst(monthName(day));
}

const WEEKDAY_NAMES = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
] as const;

const WEEKDAY_SHORT = [
  "Dom.",
  "Seg.",
  "Ter.",
  "Qua.",
  "Qui.",
  "Sex.",
  "Sáb.",
] as const;

/** "Sexta-feira, 23 de outubro": the store's day written out, which needs no read of the figures. */
export function homeDayLine(day: string): string {
  const weekday = WEEKDAY_NAMES[utcDate(day).getUTCDay()] ?? "";
  return `${weekday}, ${Number(day.slice(8, 10))} de ${monthName(day)}`;
}

/**
 * The line under the title (v7 § 3 item 1): the store's today and the time of the server's read, in two writings of the
 * same line: `long` (the weekday and the month written out) and `short` for a phone (the weekday abbreviated and the day as
 * `dd/mm`), which fits on one line at 320 px even with the longest weekday and month. The date is the
 * store's day of the read, never the device's. A no-break space ties "às" to the time, so the time never stands alone
 * on the second line.
 */
export function homeUpdatedLines(
  generatedAt: string,
  timezone: string | null
): { long: string; short: string } | null {
  const instant = new Date(generatedAt);
  if (Number.isNaN(instant.getTime())) {
    return null;
  }
  const day = calendarDayInTimezone(instant, timezone);
  const { time } = clockPartsInTimezone(instant, timezone);
  const tail = ` · atualizado às\u00a0${time}`;
  return {
    long: `${homeDayLine(day)}${tail}`,
    short: `${WEEKDAY_SHORT[utcDate(day).getUTCDay()] ?? ""}, ${shortDate(day)}${tail}`,
  };
}

/** "1 venda", "3 vendas". */
export function salesCountText(count: number): string {
  return quantityText(count, "venda", "vendas");
}

export type GoalView =
  | { goal: GoalReadModel; kind: "active"; others: number }
  | { goal: GoalReadModel; kind: "settled" }
  | { kind: "none" };

/**
 * The active goals in the order the card walks them: the ones not reached first, by the percent of the target
 * (highest first, so the nearest to being reached opens), the ones already reached last; a tie ends the sooner first.
 * A goal the plan paused is not measured, so it comes after the measured ones that are not reached, and before the
 * reached ones. The server does not say when an active goal was reached, so among the reached ones the same rule
 * applies: the higher percent first, then the sooner end.
 */
export function orderGoalsByProximity(
  goals: readonly GoalReadModel[]
): GoalReadModel[] {
  const reached = (goal: GoalReadModel) => goal.progress?.reached === true;
  return [...goals].sort(
    (a, b) =>
      Number(reached(a)) - Number(reached(b)) ||
      Number(a.paused) - Number(b.paused) ||
      goalPercentTenths(b.progress?.percent ?? null) -
        goalPercentTenths(a.progress?.percent ?? null) ||
      a.endsOn.localeCompare(b.endsOn) ||
      a.startsOn.localeCompare(b.startsOn) ||
      a.id.localeCompare(b.id)
  );
}

/** How many days back a goal that settled is still shown when no other is active (§ 5.3). */
const SETTLED_SHOWN_DAYS = 7;

/**
 * The goal of the card (AC-10, AC-11, § 5.3): the active one nearest to being reached (`orderGoalsByProximity`), with
 * how many others there are; with none active, the last one that settled (reached or missed, never a cancelled one) in the last `SETTLED_SHOWN_DAYS` days of the store;
 * otherwise none ("Definir meta"). Reading the goals settles them, so the read is of every status.
 */
export function pickGoal(
  goals: readonly GoalReadModel[],
  today: string,
  timezone: string | null
): GoalView {
  const { active, settled } = groupGoals(goals);
  const [first] = orderGoalsByProximity(active);
  if (first) {
    return { goal: first, kind: "active", others: active.length - 1 };
  }
  // today and the `SETTLED_SHOWN_DAYS` - 1 days before it: `SETTLED_SHOWN_DAYS` days of the store's calendar
  const since = addDays(today, 1 - SETTLED_SHOWN_DAYS);
  const recent = settled.find(
    (goal) =>
      (goal.status === "completed" || goal.status === "missed") &&
      goal.settledAt !== null &&
      storeToday(goal.settledAt, timezone) >= since
  );
  return recent ? { goal: recent, kind: "settled" } : { kind: "none" };
}

/** Whether a goal ended in a month before the one of `today`: what it reached is the past month's, not this month's. */
export function endedInPastMonth(
  goal: Pick<GoalReadModel, "endsOn">,
  today: string
): boolean {
  return goal.endsOn < firstOfMonth(today);
}

/**
 * "Outubro: R$ 166.619,00 de R$ 200.000,00 (não atingida)": the line under the invitation to set this month's goal. A
 * goal that began on the 1st is the month's and is named by it; one with any other period says its period
 * ("25 a 31/10"), because the month would claim more than the goal measured.
 */
export function pastGoalSummary(
  goal: Pick<
    GoalReadModel,
    "achievedValue" | "endsOn" | "kind" | "startsOn" | "status" | "target"
  >
): string {
  const outcome = goal.status === "completed" ? "atingida" : "não atingida";
  const label =
    goal.startsOn === firstOfMonth(goal.endsOn)
      ? monthTitle(goal.endsOn)
      : goalPeriodShort(goal);
  if (goal.achievedValue === null) {
    return `${label}: meta ${outcome}`;
  }
  return `${label}: ${formatGoalValue(goal.kind, goal.achievedValue)} de ${formatGoalValue(goal.kind, goal.target)} (${outcome})`;
}

/** "18/10/2026" for "2026-10-18". */
export function fullDate(day: string): string {
  return `${shortDate(day)}/${day.slice(0, 4)}`;
}

/**
 * A period written the short way: "1 a 31/10" within a month, "26/09 a 25/10" across two, "25/10" for one day. The year
 * goes on both ends ("05/11/2025 a 05/11/2026", "1 a 31/12/2025") when they are in different years or, given
 * `thisYear`, when the last day is not in that year: without it a range that crosses a year reads as a single day.
 */
export function periodShort(
  first: string,
  last: string,
  thisYear?: string
): string {
  const withYear =
    first.slice(0, 4) !== last.slice(0, 4) ||
    (thisYear !== undefined && last.slice(0, 4) !== thisYear);
  const write = withYear ? fullDate : shortDate;
  if (first === last) {
    return write(last);
  }
  if (first.slice(0, 7) === last.slice(0, 7)) {
    return `${Number(first.slice(8, 10))} a ${write(last)}`;
  }
  return `${write(first)} a ${write(last)}`;
}

/** "1 a 31/10": the period of a goal (AC-10). */
export function goalPeriodShort(
  goal: Pick<GoalReadModel, "endsOn" | "startsOn">
): string {
  return periodShort(goal.startsOn, goal.endsOn);
}

/**
 * What is left of an active goal on the store's today (v7 § 3 item 9): "faltam 6 dias" counts the days after today up
 * to the last one; on the last day, "último dia". Null for a goal that has not begun or whose period is over.
 */
export function goalDaysLeftText(
  goal: Pick<GoalReadModel, "endsOn" | "startsOn">,
  today: string
): string | null {
  if (goal.startsOn > today || goal.endsOn < today) {
    return null;
  }
  const left = daysBetween(today, goal.endsOn);
  if (left === 0) {
    return "último dia";
  }
  return left === 1 ? "falta 1 dia" : `faltam ${formatQuantity(left)} dias`;
}

/** A count of sales as the server writes it. */
const WHOLE_NUMBER = /^\d+$/;

/** The days the rhythm of a projection is taken from: the `RHYTHM_DAYS` whole days before today (today is not over). */
export const RHYTHM_DAYS = 7;

export type GoalProjection =
  /** The rhythm does not reach the target: "chega a R$ 3.380,00 em 31/10". */
  | {
      kind: "short";
      /** The last day of the goal, "31/10". */
      on: string;
      /** "R$ 3.380,00" or "45 vendas". */
      value: string;
    }
  /** The rhythm crosses the target: "a meta é batida em 28/10" ("até 31/10" when that is the last day). */
  | {
      kind: "reaches";
      /** The day the projected total crosses the target, "28/10". */
      on: string;
      /** Whether that day is the last of the goal. */
      onLastDay: boolean;
    }
  /** Nothing sold in the `RHYTHM_DAYS` days: no rhythm to project. */
  | { kind: "no_sales" };

/**
 * "No ritmo atual, deve chegar a R$ 3.380,00 em 31/10." (the help of the block says it is the mean of the last `RHYTHM_DAYS` days
 * repeated), only from what is known; when the rhythm crosses the target, the day it does ("a meta deve ser batida
 * em" that day), and with nothing sold in the `RHYTHM_DAYS` days no figure at all (a "chega a" equal to what was reached is no estimate):
 * the goal's own measure today (the server's `progress.value`) plus, for each day after today up to its last one, the
 * mean of the `RHYTHM_DAYS` whole days before today, from the daily series the server sent (`month.daily` and `before.daily`):
 *
 *   projection = value + round_half_up(sum of the `RHYTHM_DAYS` days × days left ÷ `RHYTHM_DAYS`)
 *
 * in exact cents (net sales) or in sales (number of sales). Only for those two measures: the estimated result needs
 * the costs of each day, and a day with no known cost would turn the rhythm into a guess. None when the goal is
 * paused, reached, not begun, on its last day or over, when the series does not cover the `RHYTHM_DAYS` days (a copy kept before
 * the series existed), when the `RHYTHM_DAYS` days returned more than they sold (a negative rhythm projects nothing anyone would
 * aim at), or when a value is not one the server writes: never a zero in place of what is not known. `today` is the
 * store's day of the series' read; the goals are another read of the same opening, so at the turn of the day the two
 * may be a day apart, and the estimate then counts one day less: it is an estimate, and says so.
 */
export function goalProjection(
  goal: GoalReadModel,
  series: { before: Daily | undefined; month: Daily | undefined },
  today: string
): GoalProjection | null {
  const { progress } = goal;
  if (
    goal.paused ||
    progress === null ||
    progress.reached ||
    progress.periodEnded ||
    goal.kind === "operating_result" ||
    goal.startsOn > today ||
    goal.endsOn <= today ||
    series.before === undefined ||
    series.month === undefined
  ) {
    return null;
  }
  const all = [...series.before, ...series.month];
  const rhythm: Daily = [];
  for (let back = RHYTHM_DAYS; back >= 1; back -= 1) {
    const date = addDays(today, -back);
    const day = all.find((entry) => entry.date === date);
    if (!day) {
      return null;
    }
    rhythm.push(day);
  }
  const left = daysBetween(today, goal.endsOn);
  const days = BigInt(RHYTHM_DAYS);
  /** The projected total on the `ahead`-th day after today, by the same formula as the last day. */
  let total: (ahead: number) => bigint;
  let target: bigint;
  let sold: bigint;
  if (goal.kind === "sale_count") {
    if (
      !(WHOLE_NUMBER.test(progress.value) && WHOLE_NUMBER.test(goal.target))
    ) {
      return null;
    }
    sold = rhythm.reduce((sum, day) => sum + BigInt(day.salesCount), 0n);
    const measured = BigInt(progress.value);
    target = BigInt(goal.target);
    total = (ahead) => measured + divideHalfUp(sold * BigInt(ahead), days);
  } else {
    let measured: bigint;
    try {
      sold = Money.from(sumNetSales(rhythm)).minorUnits;
      measured = Money.from(progress.value).minorUnits;
      target = Money.from(goal.target).minorUnits;
    } catch {
      return null;
    }
    if (sold < 0n) {
      return null;
    }
    total = (ahead) => measured + divideHalfUp(sold * BigInt(ahead), days);
  }
  if (sold === 0n) {
    return { kind: "no_sales" };
  }
  if (total(left) >= target) {
    let ahead = 1;
    while (total(ahead) < target) {
      ahead += 1;
    }
    return {
      kind: "reaches",
      on: shortDate(addDays(today, ahead)),
      onLastDay: ahead === left,
    };
  }
  const projected = total(left);
  return {
    kind: "short",
    on: shortDate(goal.endsOn),
    value:
      goal.kind === "sale_count"
        ? salesCountText(Number(projected))
        : formatBrlAmount(Money.fromMinorUnits(projected).toString()),
  };
}

/** A page of a list of balances: as many as came, and whether there are more than a page. */
export interface BalancesPage {
  count: number;
  more: boolean;
}

/** "3 variantes", "1 variante", "100 ou mais variantes" (AC-13: a page has 100). */
function variantsText(page: BalancesPage): string {
  if (page.more) {
    return "100 ou mais variantes";
  }
  return quantityText(page.count, "variante", "variantes");
}

export interface AttentionLine {
  href: string;
  id: "device" | "low-stock" | "unknown-cost" | "without-stock";
  /** The next step, written under the line: only the cost one has it ("Informe para as próximas vendas."), the screen of the others says what to do. */
  next: string | null;
  /** What needs attention, with its number: "1 variante sem custo". */
  text: string;
}

export interface AttentionInput {
  /** Variants of active products with a balance above zero and at most the store's limit (Baixo), null when the warning is off or not read. */
  lowStock?: BalancesPage | null | undefined;
  /** Operations of this device that the server refused (the local summary, ADR 0038). */
  refused: number;
  /** The month's item lines sold with an unknown cost (`quality.itemLinesWithUnknownCost`), null when not read. */
  soldWithoutCost: number | null;
  /** Variants of active products whose cost is unknown (C), null when not read or not readable. */
  unknownCost: BalancesPage | null;
  /** Variants of active products with no stock (S), null when not read or not readable. */
  withoutStock: BalancesPage | null;
}

/** The most lines the block shows (AC-12). */
const MAX_ATTENTION_LINES = 3;

/**
 * The lines of "Precisa de ação", in the order of AC-12, at most three, each with a real number and the link
 * that resolves it. The payment line (2) waits for the reading of the plan (corte assinatura-e-cancelar). The
 * unknown cost line exists only when the month sold something without a cost **and** the list filtered by it has a
 * variant (AC-14 emendado); its number is the list's. The low stock line comes last, after "sem saldo", and only with the
 * warning on and a variant to show: it is the first to fall to the cap.
 */
export function attentionLines(input: AttentionInput): AttentionLine[] {
  const lines: AttentionLine[] = [];
  if (input.refused > 0) {
    lines.push({
      href: "/attention",
      id: "device",
      next: null,
      text:
        input.refused === 1
          ? "1 registro recusado neste aparelho"
          : `${formatQuantity(input.refused)} registros recusados neste aparelho`,
    });
  }
  if (
    input.soldWithoutCost !== null &&
    input.soldWithoutCost > 0 &&
    input.unknownCost !== null &&
    input.unknownCost.count > 0
  ) {
    lines.push({
      href: "/inventory?filtro=sem-custo",
      id: "unknown-cost",
      next: "Informe para as próximas vendas.",
      text: `${variantsText(input.unknownCost)} sem custo`,
    });
  }
  if (input.withoutStock !== null && input.withoutStock.count > 0) {
    lines.push({
      href: "/inventory?filtro=sem-saldo",
      id: "without-stock",
      next: null,
      text: `${variantsText(input.withoutStock)} sem saldo`,
    });
  }
  if (input.lowStock && input.lowStock.count > 0) {
    lines.push({
      href: "/inventory?filtro=saldo-baixo",
      id: "low-stock",
      next: null,
      text: `${variantsText(input.lowStock)} com saldo baixo`,
    });
  }
  return lines.slice(0, MAX_ATTENTION_LINES);
}

/** What the checklist of a store with no sale asks next (AC-22, § 5.4). */
export type ChecklistNext =
  | { kind: "product" }
  | { kind: "sale" }
  | { kind: "stock"; productId: string };

/**
 * The next step: with no product, the first one; with a product but no variant with stock (the quantity is
 * optional when registering), "Dar entrada no estoque" on that product's panel; with stock, the first sale.
 */
export function checklistNext(
  firstProductId: string | null,
  hasStock: boolean
): ChecklistNext {
  if (firstProductId === null) {
    return { kind: "product" };
  }
  return hasStock
    ? { kind: "sale" }
    : { kind: "stock", productId: firstProductId };
}

/**
 * The button under the steps for the next one, or null for "product": that step shows its own two ways ("Cadastrar à mão" and
 * "Importar planilha"), so a third exit to the same place would only repeat them.
 */
export function checklistLink(next: ChecklistNext): {
  href: string;
  label: string;
} | null {
  switch (next.kind) {
    case "product":
      return null;
    case "stock":
      return {
        href: `/products?produto=${encodeURIComponent(next.productId)}`,
        label: "Dar entrada no estoque",
      };
    default:
      return { href: "/sales", label: "Fazer a 1ª venda" };
  }
}

/** True when neither A nor B counted a sale: only then the Início asks whether the store ever sold (V). */
export function noSaleCounted(
  month: Pick<PeriodSummaryReadModel, "cards">,
  before: Pick<PeriodSummaryReadModel, "cards">
): boolean {
  return month.cards.salesCount === 0 && before.cards.salesCount === 0;
}

/** The reads the Início makes, each only with its capability (§ 2.4); a block whose read is not allowed is not shown. */
export interface HomeReads {
  goals: boolean;
  inventory: boolean;
  report: boolean;
  sales: boolean;
  /**
   * The unknown cost line reads `movingAverageCost` through a filter on it: it follows the rule of that field, today
   * `inventory:read`. A role that reads the stock without the cost (none exists yet) must lose this line too.
   */
  unknownCost: boolean;
}

export function homeReads(role: string): HomeReads {
  const can = (capability: string) => hasCapabilityForRole(role, capability);
  return {
    goals: can("goal:manage"),
    inventory: can("inventory:read"),
    report: can("report:read"),
    sales: can("sale:read"),
    unknownCost: can("inventory:read"),
  };
}

/** After this long from the server's read, the copy says its numbers may be out of date (AC-31 emendado: 24 h). */
const COPY_FRESH_MS = 24 * 3_600_000;
/** A store's now (device clock plus skew) this far before the server's read means a wrong device clock: nothing of the copy is taken as of today. */
const CLOCK_BEHIND_MS = 5 * 60_000;

/**
 * How the copy stands now (§ 7.2): out of date after 24 h of its read, and today's only on the store's day of the
 * read. Both from the server's clock (`generatedAt`); a store's now before it means a wrong device clock, so the copy is neither today's
 * nor vouched for (the "Hoje" and the age use the server's read, never the device's date alone).
 * `clockSkewMs` is the server's clock minus the device's at that read (0 for a copy kept without it): the device's `now`
 * plus it is the store's now, so a clock a few minutes off does not move the store's day, nor make a copy read a moment
 * ago look as if it came from the future. The clock is wrong only when the store's now is before the read.
 */
export function copyStanding(
  confirmedAt: string,
  readAt: string,
  now: number,
  timezone: string | null,
  clockSkewMs = 0
): { stale: boolean; todayShown: boolean } {
  const storeNow = now + clockSkewMs;
  const age = storeNow - Date.parse(confirmedAt);
  const clockBehind = storeNow < Date.parse(readAt) - CLOCK_BEHIND_MS;
  return {
    stale: clockBehind || age > COPY_FRESH_MS,
    todayShown:
      !clockBehind &&
      storeToday(readAt, timezone) ===
        calendarDayInTimezone(new Date(storeNow), timezone),
  };
}

/** "Confirmado em 14/10, 12:30", and "· pode estar desatualizado" after 24 h: the line under the title for a copy (AC-28, AC-31). */
export function copyLine(
  confirmedAt: string,
  timezone: string | null,
  stale: boolean
): string {
  const instant = new Date(confirmedAt);
  if (Number.isNaN(instant.getTime())) {
    return "";
  }
  const { time } = clockPartsInTimezone(instant, timezone);
  const line = `Confirmado em ${shortDate(calendarDayInTimezone(instant, timezone))}, ${time}`;
  return stale ? `${line} · pode estar desatualizado` : line;
}

/** The goal of the card without a connection (§ 7.3, emenda (ii) do ADR 0056). */
export type OfflineGoal =
  | { ended: boolean; goal: GoalReadModel; kind: "active" }
  | {
      /** The month of `today` ("Novembro") when the goal is from a month already over; absent otherwise. */
      currentMonth?: string;
      goal: GoalReadModel;
      kind: "settled";
    }
  | { kind: "online-only" };

/**
 * The goal kept on the device, as it can be told now: an active one is "em andamento" only while today, in the
 * store's zone, is inside its period; after its end it says the result comes with the connection, with no percent.
 * A goal paused by the plan stays as it was read. With no goal kept (or none to show any more), goals are only with
 * a connection: the device cannot know whether one was set elsewhere since.
 */
export function offlineGoal(
  view: GoalView | null,
  today: string,
  timezone: string | null
): OfflineGoal {
  if (view === null) {
    return { kind: "online-only" };
  }
  if (view.kind === "active") {
    return {
      ended: !view.goal.paused && today > view.goal.endsOn,
      goal: view.goal,
      kind: "active",
    };
  }
  if (view.kind === "settled") {
    // the same `SETTLED_SHOWN_DAYS` days as with a connection, counted from today
    const kept = pickGoal([view.goal], today, timezone);
    if (kept.kind !== "settled") {
      return { kind: "online-only" };
    }
    return endedInPastMonth(kept.goal, today)
      ? { ...kept, currentMonth: monthTitle(today) }
      : kept;
  }
  return { kind: "online-only" };
}

/**
 * What "Nova venda" says without a connection (AC-30): a promise only when this device can keep a sale now. When the
 * line under the title already says "Sem conexão." (no copy), this one does not repeat it, and says nothing when the
 * device cannot keep a sale (the title line already says the sales come back with the connection).
 */
export function newSaleOfflineText(
  canSellOffline: boolean,
  titleSaysNoConnection: boolean
): string | null {
  if (canSellOffline) {
    return titleSaysNoConnection
      ? "A venda é enviada quando a conexão voltar."
      : "Sem conexão. A venda é enviada quando a conexão voltar.";
  }
  return titleSaysNoConnection
    ? null
    : "Sem conexão. Não dá para vender agora.";
}

/**
 * The line under the title without a connection and without a copy: why the cards say "Sem conexão", said once. When
 * this device can keep a sale, the line under "Nova venda" says that, so this one speaks of the figures only.
 */
export function noCopyText(canSellOffline: boolean): string {
  return canSellOffline
    ? "Sem conexão. Os números voltam com a conexão."
    : "Sem conexão. Os números e as vendas voltam com a conexão.";
}
