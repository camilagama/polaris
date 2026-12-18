export const MONTH_NAMES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
] as const;

export const MONTH_ABBREVIATIONS = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
] as const;

/** "janeiro" for "2026-01-15" or "2026-01"; an input without a valid month comes back as it is. */
export function monthName(day: string): string {
  return MONTH_NAMES[Number(day.slice(5, 7)) - 1] ?? day;
}

/** "jan" for "2026-01-15" or "2026-01": the label of a month on the x axis (AC-7). */
export function monthAbbreviation(day: string): string {
  return MONTH_ABBREVIATIONS[Number(day.slice(5, 7)) - 1] ?? day;
}
