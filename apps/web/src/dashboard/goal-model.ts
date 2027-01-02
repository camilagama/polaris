import type { GoalReadModel } from "@polaris/contracts";
import { Money } from "@polaris/domain/money/money";
import {
  EARLIEST_EXPENSE_COMPETENCE,
  MAX_EXPENSE_COMPETENCE_DAYS_AHEAD,
} from "@polaris/domain/expenses/expense";
import { calendarDaysBetween } from "@polaris/domain/inventory/calendar-date";
import {
  isGoalKind,
  MAX_GOAL_NAME_LENGTH,
  MAX_GOAL_PERIOD_DAYS,
  MAX_SALE_COUNT_TARGET,
} from "@polaris/domain/goals/goal";
import {
  addDays,
  MONEY_DECIMALS_TEXT,
  MONEY_INVALID_TEXT,
  type MoneyInputError,
  moneyInputText,
  monthBounds,
  parseMoneyInput,
} from "../expenses/expense-model";
import { calendarDayInTimezone, isCalendarDate } from "../lib/dates";
import { ESTIMATED_RESULT_LABEL, NET_SALES_LABEL } from "./dashboard-model";
import {
  formatBrlAmount,
  formatCalendarDate,
  formatQuantity,
} from "../lib/format";
import { trimmedCodePoints } from "../lib/trimmed-length";

/**
 * Pure helpers of the goals panel: labels, how a goal value reads, the width of
 * the progress bar and the checks of what a person types. Money stays exact
 * decimal text; the progress percent is the server's text, only read here.
 */

export type GoalKind = GoalReadModel["kind"];
export type GoalStatus = GoalReadModel["status"];

interface GoalKindOption {
  /** One plain sentence on what the goal measures. */
  hint: string;
  key: GoalKind;
  label: string;
}

/** The three measures, in the order the form offers them. */
export const GOAL_KIND_OPTIONS: readonly GoalKindOption[] = [
  {
    hint: "Soma das vendas confirmadas menos descontos e devoluções, como no cartão “Vendas líquidas”.",
    key: "net_sales",
    label: NET_SALES_LABEL,
  },
  {
    hint: "Estimativa, como no cartão “Resultado estimado”: não é lucro líquido nem dinheiro já recebido.",
    key: "operating_result",
    label: ESTIMATED_RESULT_LABEL,
  },
  {
    hint: "Quantidade de vendas confirmadas no período, como no cartão “Vendas”.",
    key: "sale_count",
    label: "Número de vendas",
  },
];

export function goalKindLabel(kind: GoalKind): string {
  return GOAL_KIND_OPTIONS.find((option) => option.key === kind)?.label ?? kind;
}

export function goalKindHint(kind: GoalKind): string {
  return GOAL_KIND_OPTIONS.find((option) => option.key === kind)?.hint ?? "";
}

const statusLabels: Record<GoalStatus, string> = {
  active: "Em andamento",
  cancelled: "Cancelada",
  completed: "Concluída",
  missed: "Não atingida",
};

export function goalStatusLabel(status: GoalStatus): string {
  return statusLabels[status];
}

/** The badge for a status (a paused goal warns); the text always carries the meaning. */
export function goalBadgeVariant(
  status: GoalStatus,
  paused: boolean
): "ink" | "outline" | "secondary" | "warning" {
  if (paused) {
    return "warning";
  }
  if (status === "active") {
    return "secondary";
  }
  return status === "completed" ? "secondary" : "outline";
}

/** What the goal is called on screen: its own name, or what it measures. */
export function goalTitle(goal: Pick<GoalReadModel, "kind" | "name">): string {
  return goal.name ?? goalKindLabel(goal.kind);
}

/** A target or a measured value: BRL for money goals, a whole number for a count. */
export function formatGoalValue(kind: GoalKind, value: string): string {
  if (kind === "sale_count") {
    const count = Number(value);
    return Number.isSafeInteger(count) ? formatQuantity(count) : value;
  }
  return formatBrlAmount(value);
}

/** What was missing to reach the target, written like the target. */
export function goalShortfallText(
  goal: Pick<GoalReadModel, "achievedValue" | "kind" | "target">
): string {
  const achieved = goal.achievedValue ?? "0";
  if (goal.kind === "sale_count") {
    return formatGoalValue(
      goal.kind,
      String(Number(goal.target) - Number(achieved))
    );
  }
  const gap =
    Money.from(goal.target).minorUnits - Money.from(achieved).minorUnits;
  return formatBrlAmount(Money.fromMinorUnits(gap).toString());
}

const percentTextPattern = /^(-?)(\d+)(?:\.(\d))?\d*$/;
const FULL_BAR_TENTHS = 1000;

/**
 * Width of the progress bar, 0 to 100, from the server's percent text ("37.5").
 * No percent (nothing positive yet) or a negative one is an empty bar; more
 * than the target is a full bar. Read as tenths of a percent, never as money.
 */
export function goalProgressWidth(percent: string | null): number {
  return Math.min(goalPercentTenths(percent), FULL_BAR_TENTHS) / 10;
}

/** The server's percent text in tenths of a percent, with no ceiling (to order goals); none or negative is 0. */
export function goalPercentTenths(percent: string | null): number {
  if (percent === null) {
    return 0;
  }
  const match = percentTextPattern.exec(percent.trim());
  if (!match || match[1] === "-") {
    return 0;
  }
  return Number(match[2]) * 10 + Number(match[3] ?? "0");
}

/** "37,5%" for "37.5"; a progress that is not positive reads "0%". */
export function formatGoalPercent(percent: string | null): string {
  if (percent === null) {
    return "0%";
  }
  const text = percent.trim();
  if (!percentTextPattern.test(text) || text.startsWith("-")) {
    return "0%";
  }
  return `${text.replace(".", ",")}%`;
}

/** True when the period has not begun on the organization's today. */
export function goalNotStarted(
  goal: Pick<GoalReadModel, "startsOn">,
  today: string
): boolean {
  return goal.startsOn > today;
}

/** dd/mm/aaaa of an instant, on the calendar of the organization's time zone. */
export function formatGoalDate(
  instant: string,
  timezone: string | null
): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) {
    return instant;
  }
  return formatCalendarDate(calendarDayInTimezone(date, timezone));
}

/** The instant a goal turned final, as a day: when it settled, or was cancelled. Only a cancelled goal shows it: a missed one shows the end of its period. */
export function goalFinalDate(
  goal: Pick<GoalReadModel, "settledAt" | "updatedAt">,
  timezone: string | null
): string {
  return formatGoalDate(goal.settledAt ?? goal.updatedAt, timezone);
}

export interface GoalGroups {
  active: GoalReadModel[];
  settled: GoalReadModel[];
}

function byEndThenStart(a: GoalReadModel, b: GoalReadModel): number {
  return (
    a.endsOn.localeCompare(b.endsOn) ||
    a.startsOn.localeCompare(b.startsOn) ||
    a.id.localeCompare(b.id)
  );
}

function finalInstant(goal: GoalReadModel): string {
  return goal.settledAt ?? goal.updatedAt;
}

/** The date the card of a final goal shows, as YYYY-MM-DD: the period's end, or the store's day of the cancellation. */
function shownDay(goal: GoalReadModel, timezone: string | null): string {
  return goal.status === "cancelled"
    ? calendarDayInTimezone(new Date(finalInstant(goal)), timezone)
    : goal.endsOn;
}

/**
 * Active goals first (the nearest end first), then the final ones (the latest date shown first). `timezone` only dates
 * the cancelled ones, so a caller that reads just `active` leaves it out.
 */
export function groupGoals(
  goals: readonly GoalReadModel[],
  timezone: string | null = null
): GoalGroups {
  return {
    active: goals
      .filter((goal) => goal.status === "active")
      .sort(byEndThenStart),
    settled: goals
      .filter((goal) => goal.status !== "active")
      .sort(
        (a, b) =>
          shownDay(b, timezone).localeCompare(shownDay(a, timezone)) ||
          finalInstant(b).localeCompare(finalInstant(a)) ||
          a.id.localeCompare(b.id)
      ),
  };
}

// --------------------------------------------------------------------- target

const BRL_PREFIX = "R$ ";

type TargetResult = { ok: true; value: string } | { error: string; ok: false };

const wholeNumberPattern = /^\d+$/;

const moneyMessages: Record<MoneyInputError, string> = {
  empty: "Informe o valor da meta.",
  invalid: MONEY_INVALID_TEXT,
  negative: "O valor da meta não pode ser negativo.",
  not_positive: "O valor da meta precisa ser maior que zero.",
  too_large: "O valor da meta é grande demais.",
  too_many_decimals: MONEY_DECIMALS_TEXT,
};

function countTarget(text: string): TargetResult {
  const trimmed = text.trim();
  if (trimmed === "") {
    return { error: moneyMessages.empty, ok: false };
  }
  if (!wholeNumberPattern.test(trimmed)) {
    return { error: "Use só números inteiros, por exemplo 50.", ok: false };
  }
  const count = Number(trimmed);
  if (count < 1) {
    return { error: moneyMessages.not_positive, ok: false };
  }
  if (count > MAX_SALE_COUNT_TARGET) {
    return {
      error: `O valor da meta é de no máximo ${formatQuantity(MAX_SALE_COUNT_TARGET)} vendas.`,
      ok: false,
    };
  }
  return { ok: true, value: String(count) };
}

/**
 * What a person typed as a target, as the text the API takes: "1500.50" for the
 * money goals (it reads "1.500,50" too), a whole number for the count.
 */
export function parseGoalTarget(kind: GoalKind, text: string): TargetResult {
  if (kind === "sale_count") {
    return countTarget(text);
  }
  const money = parseMoneyInput(text);
  return money.ok
    ? { ok: true, value: money.value }
    : { error: moneyMessages[money.error], ok: false };
}

/** A goal's target as a person types it, to fill the field when editing. */
export function goalTargetInputText(
  goal: Pick<GoalReadModel, "kind" | "target">
): string {
  return goal.kind === "sale_count" ? goal.target : moneyInputText(goal.target);
}

// ---------------------------------------------------------------------- draft

export interface GoalDraft {
  endsOn: string;
  /** True while the type and the value are still the ones brought from the last goal. */
  fromLastGoal?: boolean;
  kind: GoalKind;
  name: string;
  startsOn: string;
  target: string;
}

export type GoalDraftField = Exclude<keyof GoalDraft, "fromLastGoal">;
export type GoalDraftErrors = Partial<
  Record<GoalDraftField, string | undefined>
>;

/** What the API takes to create a goal. */
export interface GoalCreateInput {
  endsOn: string;
  kind: GoalKind;
  name: string | null;
  startsOn: string;
  target: string;
}

/** What the API takes to change an active goal. */
export interface GoalEditInput {
  name: string | null;
  target: string;
}

/** Fields in the order they appear on the form, to focus the first wrong one. */
export const GOAL_DRAFT_FIELDS: readonly GoalDraftField[] = [
  "kind",
  "name",
  "startsOn",
  "endsOn",
  "target",
];

function latestEndFirst(a: GoalReadModel, b: GoalReadModel): number {
  return (
    b.endsOn.localeCompare(a.endsOn) || b.createdAt.localeCompare(a.createdAt)
  );
}

type LastGoalFill = Pick<GoalDraft, "fromLastGoal" | "kind" | "target">;

/**
 * What a new goal brings from the last one that ended (reached or not): its type and its value, as the field writes
 * them. Nothing while a goal is in progress, so that it is not made twice; a cancelled goal never counts.
 */
export function lastGoalFill(
  goals: readonly GoalReadModel[]
): LastGoalFill | null {
  if (goals.some((goal) => goal.status === "active")) {
    return null;
  }
  const [last] = goals
    .filter((goal) => goal.status !== "cancelled")
    .sort(latestEndFirst);
  if (!last) {
    return null;
  }
  const target =
    last.kind === "sale_count"
      ? last.target
      : formatBrlAmount(last.target).replace(BRL_PREFIX, "");
  return { fromLastGoal: true, kind: last.kind, target };
}

/** The month on screen as the goal's period: its first to its last day. */
export function defaultGoalPeriod(month: string): {
  endsOn: string;
  startsOn: string;
} {
  const bounds = monthBounds(month);
  return bounds
    ? { endsOn: bounds.to, startsOn: bounds.from }
    : { endsOn: "", startsOn: "" };
}

export function newGoalDraft(month: string): GoalDraft {
  return {
    ...defaultGoalPeriod(month),
    kind: "net_sales",
    name: "",
    target: "",
  };
}

function nameError(name: string): string | null {
  return trimmedCodePoints(name) > MAX_GOAL_NAME_LENGTH
    ? `Use no máximo ${MAX_GOAL_NAME_LENGTH} caracteres.`
    : null;
}

function startError(startsOn: string, today: string): string | null {
  if (!isCalendarDate(startsOn)) {
    return "Informe uma data de início válida.";
  }
  if (startsOn < EARLIEST_EXPENSE_COMPETENCE) {
    return "O início não pode ser anterior a 2000.";
  }
  return startsOn > addDays(today, MAX_EXPENSE_COMPETENCE_DAYS_AHEAD)
    ? "O início pode ser no máximo um ano à frente."
    : null;
}

function endError(startsOn: string, endsOn: string): string | null {
  if (!isCalendarDate(endsOn)) {
    return "Informe uma data de término válida.";
  }
  if (!isCalendarDate(startsOn)) {
    return null;
  }
  if (endsOn < startsOn) {
    return "O término não pode ser antes do início.";
  }
  return calendarDaysBetween(startsOn, endsOn) + 1 > MAX_GOAL_PERIOD_DAYS
    ? `O período não pode passar de ${MAX_GOAL_PERIOD_DAYS} dias.`
    : null;
}

/**
 * A rule of the screen only, kept out of `validateGoalDraft`, which mirrors the server: a new goal does not end before
 * today, since a settled goal can be neither edited, cancelled nor deleted.
 */
export function endedPeriodError(endsOn: string, today: string): string | null {
  return endsOn < today ? "Escolha um período que ainda não terminou." : null;
}

/**
 * Checks a new goal the way the server will, so mistakes show next to the field
 * before anything is sent. `input` is set only when nothing is wrong.
 */
export function validateGoalDraft(
  draft: GoalDraft,
  today: string
): {
  errors: GoalDraftErrors;
  input: GoalCreateInput | null;
} {
  const errors: GoalDraftErrors = {};
  if (!isGoalKind(draft.kind)) {
    errors.kind = "Escolha o que a meta mede.";
  }
  const name = nameError(draft.name);
  if (name) {
    errors.name = name;
  }
  if (draft.startsOn === "" && draft.endsOn === "") {
    // the two ends are one control on the form ("Período da meta"): an empty one is named as such
    errors.startsOn = "Escolha o período da meta.";
  } else {
    const start = startError(draft.startsOn, today);
    if (start) {
      errors.startsOn = start;
    }
    const end = endError(draft.startsOn, draft.endsOn);
    if (end) {
      errors.endsOn = end;
    }
  }
  const target = parseGoalTarget(draft.kind, draft.target);
  if (!target.ok) {
    errors.target = target.error;
  }
  if (!target.ok || Object.keys(errors).length > 0) {
    return { errors, input: null };
  }
  const trimmed = draft.name.trim();
  return {
    errors,
    input: {
      endsOn: draft.endsOn,
      kind: draft.kind,
      name: trimmed === "" ? null : trimmed,
      startsOn: draft.startsOn,
      target: target.value,
    },
  };
}

export type GoalEditDraft = Pick<GoalDraft, "name" | "target">;
export type GoalEditErrors = Partial<
  Record<keyof GoalEditDraft, string | undefined>
>;

/** Checks the name and the target of an active goal being edited. */
export function validateGoalEdit(
  kind: GoalKind,
  draft: GoalEditDraft
): { errors: GoalEditErrors; input: GoalEditInput | null } {
  const errors: GoalEditErrors = {};
  const name = nameError(draft.name);
  if (name) {
    errors.name = name;
  }
  const target = parseGoalTarget(kind, draft.target);
  if (!target.ok) {
    errors.target = target.error;
  }
  if (!target.ok || Object.keys(errors).length > 0) {
    return { errors, input: null };
  }
  const trimmed = draft.name.trim();
  return {
    errors,
    input: { name: trimmed === "" ? null : trimmed, target: target.value },
  };
}

/**
 * `/dashboard?meta=…`, the two links of the Início (AC-11): `nova` opens the form of a new goal, `lista` takes the
 * person to the goals. Anything else, or none, is the screen as it is; the value is never shown.
 */
export function readGoalsLink(search: string): "list" | "new" | null {
  switch (new URLSearchParams(search).get("meta")) {
    case "nova":
      return "new";
    case "lista":
      return "list";
    default:
      return null;
  }
}
