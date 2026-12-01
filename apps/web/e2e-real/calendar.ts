/**
 * Dates of the journeys, computed from T0 and the organization's time zone, never written by hand (T-125a §4.1).
 */

/** "AAAA-MM-DD" of an instant in a time zone. */
export function localDate(instant: number, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    month: "2-digit",
    timeZone,
    year: "numeric",
  }).format(new Date(instant));
}

/**
 * The extreme zone whose local date differs from the UTC date at T0: +14 h (Kiritimati) from 10:00 UTC on, −11 h
 * (Pago Pago) before 11:00 UTC. One of them always differs, so the "local date ≠ UTC date" class of error is
 * covered at any hour of the run.
 */
export function extremeTimeZone(
  t0: number
): "Pacific/Kiritimati" | "Pacific/Pago_Pago" {
  const utc = localDate(t0, "UTC");
  return localDate(t0, "Pacific/Kiritimati") === utc
    ? "Pacific/Pago_Pago"
    : "Pacific/Kiritimati";
}

/** The first day of the month of a local date, shifted by whole months. */
export function monthStart(date: string, shift = 0): string {
  const [year, month] = date.split("-").map(Number) as [number, number];
  const index = year * 12 + (month - 1) + shift;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`;
}

/** A local date shifted by whole days (calendar arithmetic, no time zone). */
export function addDays(date: string, days: number): string {
  const instant = Date.parse(`${date}T12:00:00Z`) + days * 86_400_000;
  return new Date(instant).toISOString().slice(0, 10);
}

/** The last day of the month of a local date. */
export function monthEnd(date: string): string {
  return addDays(monthStart(date, 1), -1);
}

export function isMonthEnd(date: string): boolean {
  return date === monthEnd(date);
}

/** Calendar days from `earlier` to `later`. */
export function daysBetween(earlier: string, later: string): number {
  return (
    (Date.parse(`${later}T12:00:00Z`) - Date.parse(`${earlier}T12:00:00Z`)) /
    86_400_000
  );
}

/**
 * How far back a seeded sale is sent to `sale.confirm` dated as it should be. The server accepts 30 calendar days of
 * the store's zone, counted by its real clock (T0 is that clock when the run started), so two days of margin cover a
 * run that crosses midnight and a zone a day ahead of UTC. A sale dated further back is confirmed at T0 and moved by
 * SQL (`seedDatedSale`).
 */
export const CONFIRM_REACH_DAYS = 28;

export function isBeyondConfirmReach(occurredAt: number, t0: number): boolean {
  return t0 - occurredAt > CONFIRM_REACH_DAYS * 86_400_000;
}

/** "dd/mm" of a "AAAA-MM-DD". */
export function shortDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

/**
 * A range of days as the Resultado and the Histórico write it when it ends today and starts in the same year (the
 * range of "from the 1st to today"; the app writes the years when it does not): "dd/mm a dd/mm", and a range of one
 * day (the 1st of the month) as that day with its year, "dd/mm/aaaa".
 */
export function rangeLabel(from: string, to: string): string {
  return from === to
    ? `${shortDate(from)}/${from.slice(0, 4)}`
    : `${shortDate(from)} a ${shortDate(to)}`;
}

const DAY_IN_LABEL = String.raw`\d\d/\d\d(?:/\d{4})?`;

/**
 * The name of a sales card link that counts several sales, whichever form the range takes (`rangeLabel`); the first
 * group is the count.
 */
export const SALES_LINK = new RegExp(
  `^Ver as (\\d+) vendas de ${DAY_IN_LABEL}(?: a ${DAY_IN_LABEL})? no Histórico$`
);

export interface DayRange {
  from: string;
  to: string;
}
