/**
 * CSV for the data export (plan PR104, ADR 0078) and for the files of the imports: RFC 4180 quoting,
 * UTF-8 with a byte-order mark (spreadsheets read accented text correctly with it), and no formula injection: a
 * cell that starts with a character a spreadsheet takes as a formula (=, +, -, @, tab, carriage
 * return) is written with a leading apostrophe, so opening an export never runs something a
 * customer typed into a name or a note. The JSON export keeps every value exactly as it is.
 * The data export is separated by comma. The files of the imports are separated by semicolon: a spreadsheet
 * splits the columns by the list separator of the system, which in Portuguese is not the comma. The apostrophe
 * protects a file split by its own separator: quotes only hold a cell together at the start of a field.
 */

const FORMULA_START = /^[=+\-@\t\r]/;
/** A plain number as text (the database hands money and quantities over as strings): a negative amount stays as it is. */
const PLAIN_NUMBER = /^[-+]?\d+(\.\d+)?$/;
const NEEDS_QUOTES = /[",\r\n]/;
const BYTE_ORDER_MARK = "\uFEFF";

type CsvSeparator = "," | ";";

function separatedCell(value: unknown, separator: CsvSeparator): string {
  if (value === null || value === undefined) {
    return "";
  }
  let text: string;
  if (value instanceof Date) {
    text = value.toISOString();
  } else if (typeof value === "object") {
    text = JSON.stringify(value);
  } else {
    text = String(value);
  }
  // only text can start a formula: a number or a date never does, and a negative number keeps its sign
  const isText = typeof value === "string" || typeof value === "object";
  if (isText && FORMULA_START.test(text) && !PLAIN_NUMBER.test(text)) {
    text = `'${text}`;
  }
  const needsQuotes = NEEDS_QUOTES.test(text) || text.includes(separator);
  return needsQuotes ? `"${text.replaceAll('"', '""')}"` : text;
}

/** A value as a cell of the data export. Money and quantities arrive as strings from the database and stay as they are. */
export function csvCell(value: unknown): string {
  return separatedCell(value, ",");
}

function csvWriter(separator: CsvSeparator) {
  const row = (values: readonly unknown[]): string =>
    values.map((value) => separatedCell(value, separator)).join(separator);
  /** A whole CSV file from lines already written with `row`, so a large table never sits in memory twice. */
  const file = (columns: readonly string[], lines: readonly string[]): string =>
    `${BYTE_ORDER_MARK}${[row(columns), ...lines].join("\r\n")}\r\n`;
  /** A whole CSV file: the byte-order mark, the header, then one line per row, each ending in CRLF. */
  const table = (
    columns: readonly string[],
    rows: readonly (readonly unknown[])[]
  ): string => file(columns, rows.map(row));
  return { file, row, table };
}

export const { file: csvFile, row: csvRow, table: toCsv } = csvWriter(",");

export const importCsv = csvWriter(";");
