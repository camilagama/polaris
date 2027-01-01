const decimalTextPattern = /^(-?)(\d+)(?:\.(\d+))?$/;
const thousandsPattern = /\B(?=(\d{3})+(?!\d))/g;
const trailingZerosPattern = /0+$/;
const digitsPattern = /^\d+$/;
const shortInstantFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
  minute: "2-digit",
  month: "2-digit",
});
const deviceDateFormatter = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
});
const deviceTimeFormatter = new Intl.DateTimeFormat("pt-BR", {
  timeStyle: "short",
});

const NO_BREAK_SPACE = "\u00a0";

/** The one junction of a date with its time: a comma and a no-break space, so a line that cannot hold the time moves the whole `14/10/2026, 09:00` down and never leaves the hour alone. */
function joinDateAndTime(date: string, time: string): string {
  return `${date},${NO_BREAK_SPACE}${time}`;
}

export const MINUS_SIGN = "\u2212";

/** The whole part of a typed amount with a dot at each thousand. A group never starts with 0: "0.125" is not a thousand. */
export const DOT_GROUPED_WHOLE = /^[1-9]\d{0,2}(?:\.\d{3})+$/;

/**
 * "1.250,00" becomes "1250,00". Any other text comes back as it is: what a dot without a comma means is for each
 * field to decide.
 */
export function withoutThousandsDots(text: string): string {
  const [whole = "", decimals = "", ...rest] = text.split(",");
  return rest.length === 0 &&
    digitsPattern.test(decimals) &&
    DOT_GROUPED_WHOLE.test(whole)
    ? `${whole.replaceAll(".", "")},${decimals}`
    : text;
}

/** The typographic minus (U+2212) in place of the hyphen of a decimal text: one sign for every negative amount on screen. */
function signText(sign: string): string {
  return sign ? MINUS_SIGN : "";
}

/** Formats an exact decimal string as BRL without going through a float; a negative amount starts with "−" (U+2212). */
export function formatBrlAmount(value: string): string {
  const match = decimalTextPattern.exec(value.trim());
  if (!match) {
    return value;
  }
  const sign = signText(match[1] ?? "");
  const whole = (match[2] ?? "0").replace(thousandsPattern, ".");
  const trimmed = (match[3] ?? "").replace(trailingZerosPattern, "");
  const fraction = trimmed.padEnd(2, "0");
  return `${sign}R$ ${whole},${fraction}`;
}

/** Reais always to the cent, half-up from the exact decimal text and without a float: "19.395" becomes "R$ 19,40". */
export function formatBrlCents(value: string): string {
  const match = decimalTextPattern.exec(value.trim());
  if (!match) {
    return value;
  }
  const sign = signText(match[1] ?? "");
  const fraction = match[3] ?? "";
  const cents = BigInt(`${match[2]}${fraction.slice(0, 2).padEnd(2, "0")}`);
  const rounded = fraction.charAt(2) >= "5" ? cents + 1n : cents;
  const digits = rounded.toString().padStart(3, "0");
  const whole = digits.slice(0, -2).replace(thousandsPattern, ".");
  const isZero = rounded === 0n;
  return `${isZero ? "" : sign}R$ ${whole},${digits.slice(-2)}`;
}

/** An instant in the device's locale and, without `timeZone`, its time zone, e.g. `14/10/2026, 09:00` (a no-break space after the comma). An unknown zone falls back to the device zone. */
export function formatInstant(value: string, timeZone?: string | null): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  if (timeZone) {
    try {
      return joinDateAndTime(
        new Intl.DateTimeFormat("pt-BR", {
          dateStyle: "short",
          timeZone,
        }).format(date),
        new Intl.DateTimeFormat("pt-BR", {
          timeStyle: "short",
          timeZone,
        }).format(date)
      );
    } catch {
      return formatInstant(value);
    }
  }
  return joinDateAndTime(
    deviceDateFormatter.format(date),
    deviceTimeFormatter.format(date)
  );
}

/** The day of an instant in the device zone, without the time (`14/10/2026`); a value that is no instant is shown as it came. */
export function formatInstantDay(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : deviceDateFormatter.format(date);
}

/** The local time of an instant in the device's locale and time zone, e.g. `09:00`. Unlike the other formatters here, an unreadable instant gives `""`, not the input text. */
export function formatLocalTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : deviceTimeFormatter.format(date);
}

/** An instant without the year, in the device's locale and time zone, e.g. `13/10, 15:30` (a no-break space after the comma). */
export function formatShortInstant(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  const parts = Object.fromEntries(
    shortInstantFormatter
      .formatToParts(date)
      .map((part) => [part.type, part.value])
  );
  return joinDateAndTime(
    `${parts.day}/${parts.month}`,
    `${parts.hour}:${parts.minute}`
  );
}

/** A YYYY-MM-DD calendar day with the local time of an instant, joined the way `formatInstant` joins them, e.g. `14/10/2026, 09:00`. The day and the instant can differ (a sale dated for another day); an unreadable instant leaves the day alone. */
export function formatCalendarDateTime(day: string, instant: string): string {
  const time = formatLocalTime(instant);
  const date = formatCalendarDate(day);
  return time ? joinDateAndTime(date, time) : date;
}

/** dd/mm/aaaa from a YYYY-MM-DD calendar date, without any time zone shift. */
export function formatCalendarDate(value: string): string {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

/** Whole units with thousands separators: 12345 becomes "12.345". A bigint keeps every digit past the safe integer. */
export function formatQuantity(value: number | bigint): string {
  return String(value).replace(thousandsPattern, ".");
}

const KB = 1000;
const MB = 1_000_000;

/** A file size the way screens write it: "820 KB" under a megabyte (never below "1 KB", never "1000 KB"), "1,2 MB" once the KB figure would round to 1000. */
export function formatFileSize(bytes: number): string {
  const kilobytes = Math.max(1, Math.round(bytes / KB));
  if (kilobytes < MB / KB) {
    return `${kilobytes} KB`;
  }
  return `${(bytes / MB).toFixed(1).replace(".", ",")} MB`;
}
