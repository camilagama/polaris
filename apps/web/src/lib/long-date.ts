const longDateFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
  year: "numeric",
});

const FIRST_OF_MONTH = /^1 de /;

/** A calendar date (YYYY-MM-DD) as "18 de janeiro de 2027"; the first of the month is ordinal in pt-BR, "1º de fevereiro de 2027". */
export function formatLongDate(date: string): string {
  return longDateFormatter
    .format(new Date(`${date}T12:00:00.000Z`))
    .replace(FIRST_OF_MONTH, "1º de ");
}
