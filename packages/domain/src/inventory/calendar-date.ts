const occurredOnPattern = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real YYYY-MM-DD calendar date (leap years included). */
export function isValidCalendarDate(value: string): boolean {
  const match = occurredOnPattern.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1) {
    return false;
  }

  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31,
    leapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  return day <= (daysInMonth[month - 1] ?? 0);
}

const DAY_MS = 86_400_000;

function utcMidnightOf(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  const midnight = new Date(0);
  midnight.setUTCFullYear(year ?? 0, (month ?? 1) - 1, day ?? 1);
  return midnight.getTime();
}

/** The calendar date `days` after `date` (before it when negative), both as YYYY-MM-DD. */
export function addCalendarDays(date: string, days: number): string {
  return new Date(utcMidnightOf(date) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** Whole calendar days from `from` to `to`; negative when `to` is the earlier date. */
export function calendarDaysBetween(from: string, to: string): number {
  return Math.round((utcMidnightOf(to) - utcMidnightOf(from)) / DAY_MS);
}

/** The first day of the month of `date`, as YYYY-MM-DD. */
export function firstOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

/** The last day of the month of `date`, as YYYY-MM-DD. */
export function lastOfMonth(date: string): string {
  return addCalendarDays(
    firstOfMonth(addCalendarDays(`${date.slice(0, 7)}-28`, 4)),
    -1
  );
}

/**
 * `date` plus whole months, a day the target month lacks clamped to its last day.
 * `months` must be an integer >= 0; a negative or fractional value can yield an invalid month.
 */
export function addMonthsClamped(date: string, months: number): string {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const monthIndex = month - 1 + months;
  const targetYear = year + Math.floor(monthIndex / 12);
  const targetMonth = (monthIndex % 12) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  return `${String(targetYear).padStart(4, "0")}-${String(targetMonth).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}
