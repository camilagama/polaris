import {
  InvalidCustomerProfileError,
  MAX_CUSTOMER_EMAIL_LENGTH,
  MAX_CUSTOMER_NAME_LENGTH,
  MAX_CUSTOMER_NOTES_LENGTH,
  MAX_CUSTOMER_PHONE_LENGTH,
  type NormalizedCustomerProfile,
  normalizeCustomerProfile,
} from "@polaris/domain/customers/customer";
import { csvFile, csvRow } from "@polaris/domain/privacy/csv";
import {
  decodeSpreadsheet,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_COLUMNS,
  IMPORT_MAX_MEGABYTES,
  IMPORT_MAX_ROWS,
  parseCsv,
} from "../../catalog/product-import-csv";
import { pluralWord } from "../../lib/count-text";
import { SERVER_EMAIL_PATTERN } from "../../lib/email-pattern";
import { formatQuantity } from "../../lib/format";
import {
  CONTACT_REQUIRED_TEXT,
  CUSTOMER_EMAIL_INVALID_TEXT,
  NAME_REQUIRED_TEXT,
} from "../customers-model";

/**
 * What the dialog "Importar planilha" of Clientes reads and decides, apart from React: the file is read here and
 * never leaves the device; each row goes through the rules of the form of a new customer (the same normalizer of the
 * domain, the same e-mail pattern, the same limits) and a row the form refuses is refused with a reason in words.
 *
 * A customer "already exists" when the store has one with the same phone (as typed) or the same e-mail (any case): the
 * rule of the form's warning, archived ones included. Nothing is neutralized on the way in (a name that starts with `=`
 * is kept as it came); the CSV of the rows that failed is written by the export's `csvRow`, which is where a cell
 * could run as a formula.
 */

export type CustomerImportColumn = "email" | "name" | "notes" | "phone";

export const CUSTOMER_IMPORT_COLUMNS: readonly CustomerImportColumn[] = [
  "name",
  "phone",
  "email",
  "notes",
];

/** The header of each column as the template writes it. */
export const CUSTOMER_IMPORT_LABELS: Record<CustomerImportColumn, string> = {
  email: "E-mail",
  name: "Nome",
  notes: "Observações",
  phone: "Telefone",
};

/** The other ways a spreadsheet names a column, compared without accents, case or repeated spaces. */
const HEADER_ALIASES: Record<CustomerImportColumn, readonly string[]> = {
  email: ["e-mail", "email", "e mail"],
  name: ["nome"],
  notes: ["observacoes", "observacao", "obs"],
  phone: ["telefone", "celular", "whatsapp"],
};

const DIACRITICS = /\p{M}/gu;
const SPACES = /\s+/g;
const HEADER_DECORATION = /[*:]+$/;

function headerKey(header: string): string {
  return header
    .normalize("NFD")
    .replace(DIACRITICS, "")
    .replace(SPACES, " ")
    .trim()
    .replace(HEADER_DECORATION, "")
    .trim()
    .toLowerCase();
}

const COLUMN_OF_HEADER = new Map<string, CustomerImportColumn>(
  CUSTOMER_IMPORT_COLUMNS.flatMap((column) =>
    HEADER_ALIASES[column].map((alias) => [alias, column] as const)
  )
);

export type CustomerImportSource = Record<CustomerImportColumn, string>;

export type CustomerImportFileProblem =
  | "empty"
  | "missing_contact_column"
  | "missing_name_column"
  | "repeated_column"
  | "too_large"
  | "too_many_columns"
  | "too_many_rows"
  | "unclosed_quote";

export const CUSTOMER_FILE_PROBLEM_MESSAGES: Record<
  CustomerImportFileProblem,
  string
> = {
  empty: "O arquivo está vazio.",
  missing_contact_column:
    'O arquivo precisa de uma coluna "Telefone" ou "E-mail".',
  missing_name_column: 'O arquivo precisa de uma coluna "Nome".',
  repeated_column: "Uma coluna aparece duas vezes no arquivo.",
  too_large: `O arquivo passa de ${IMPORT_MAX_MEGABYTES} MB. Divida em arquivos menores.`,
  too_many_columns: `Uma linha tem mais de ${IMPORT_MAX_COLUMNS} colunas. Confira se o arquivo foi salvo como CSV.`,
  too_many_rows: `O arquivo passa de ${IMPORT_MAX_ROWS} linhas. Divida em arquivos menores.`,
  unclosed_quote:
    "Uma aspa abre e não fecha no arquivo. Confira se ele foi salvo como CSV.",
};

export const NAME_TOO_LONG = `O nome pode ter até ${formatQuantity(MAX_CUSTOMER_NAME_LENGTH)} caracteres.`;
export const PHONE_TOO_LONG = `O telefone pode ter até ${formatQuantity(MAX_CUSTOMER_PHONE_LENGTH)} caracteres.`;
export const EMAIL_TOO_LONG = `O e-mail pode ter até ${formatQuantity(MAX_CUSTOMER_EMAIL_LENGTH)} caracteres.`;
export const NOTES_TOO_LONG = `As observações podem ter até ${formatQuantity(MAX_CUSTOMER_NOTES_LENGTH)} caracteres.`;
export const EXTRA_CELLS =
  "A linha tem mais colunas que o cabeçalho. Confira se um valor com vírgula está entre aspas.";
const UNKNOWN_ROW_PROBLEM = "Confira os dados desta linha.";

export interface CustomerRowError {
  /** `contact` is the pair Telefone and E-mail; `null` is the whole row. */
  column: CustomerImportColumn | "contact" | null;
  message: string;
}

export interface CustomerImportRow {
  profile: NormalizedCustomerProfile;
  rowNumber: number;
  source: CustomerImportSource;
}

export interface CustomerRefusedRow {
  errors: readonly CustomerRowError[];
  rowNumber: number;
  source: CustomerImportSource;
}

export interface CustomerExistingRow extends CustomerImportRow {
  archived: boolean;
}

interface FileRow {
  extraCells: boolean;
  rowNumber: number;
  source: CustomerImportSource;
}

export type CustomerFileRead =
  | { ignoredHeaders: string[]; kind: "ok"; rows: FileRow[] }
  | { kind: "problem"; problem: CustomerImportFileProblem };

function mapHeader(
  header: readonly string[]
):
  | { ignoredHeaders: string[]; positions: Map<CustomerImportColumn, number> }
  | { problem: CustomerImportFileProblem } {
  const positions = new Map<CustomerImportColumn, number>();
  const ignoredHeaders: string[] = [];
  for (const [index, text] of header.entries()) {
    const column = COLUMN_OF_HEADER.get(headerKey(text));
    if (column === undefined) {
      if (text.trim() !== "") {
        ignoredHeaders.push(text.trim());
      }
      continue;
    }
    if (positions.has(column)) {
      return { problem: "repeated_column" };
    }
    positions.set(column, index);
  }
  if (!positions.has("name")) {
    return { problem: "missing_name_column" };
  }
  if (!(positions.has("phone") || positions.has("email"))) {
    return { problem: "missing_contact_column" };
  }
  return { ignoredHeaders, positions };
}

/** The bytes of the file chosen; one past the size of an import is not read at all. */
export async function readCustomerFileBytes(
  file: Pick<File, "arrayBuffer" | "size">
): Promise<Uint8Array | null> {
  if (file.size > IMPORT_MAX_BYTES) {
    return null;
  }
  return new Uint8Array(await file.arrayBuffer());
}

/** The rows of the file under the header, as the cells came; a problem of the whole file otherwise. */
export function readCustomerFile(bytes: Uint8Array): CustomerFileRead {
  const decoded = decodeSpreadsheet(bytes);
  if (decoded.kind === "too_large") {
    return { kind: "problem", problem: "too_large" };
  }
  const parsed = parseCsv(decoded.text);
  if (parsed.kind !== "ok") {
    return {
      kind: "problem",
      problem: parsed.kind === "empty" ? "empty" : parsed.kind,
    };
  }
  const columns = mapHeader(parsed.header);
  if ("problem" in columns) {
    return { kind: "problem", problem: columns.problem };
  }
  const { ignoredHeaders, positions } = columns;
  const cell = (cells: readonly string[], column: CustomerImportColumn) => {
    const position = positions.get(column);
    return position === undefined ? "" : (cells[position] ?? "");
  };
  return {
    ignoredHeaders,
    kind: "ok",
    rows: parsed.records.map(({ cells, rowNumber }) => ({
      extraCells: cells
        .slice(parsed.header.length)
        .some((extra) => extra.trim() !== ""),
      rowNumber,
      source: {
        email: cell(cells, "email"),
        name: cell(cells, "name"),
        notes: cell(cells, "notes"),
        phone: cell(cells, "phone"),
      },
    })),
  };
}

function nameError(name: string): CustomerRowError | null {
  if (name === "") {
    return { column: "name", message: NAME_REQUIRED_TEXT };
  }
  return name.length > MAX_CUSTOMER_NAME_LENGTH
    ? { column: "name", message: NAME_TOO_LONG }
    : null;
}

function emailError(email: string): CustomerRowError | null {
  if (email === "") {
    return null;
  }
  if (email.length > MAX_CUSTOMER_EMAIL_LENGTH) {
    return { column: "email", message: EMAIL_TOO_LONG };
  }
  return SERVER_EMAIL_PATTERN.test(email)
    ? null
    : { column: "email", message: CUSTOMER_EMAIL_INVALID_TEXT };
}

/** Every rule of the form for one row, each with its column; empty when the row is a customer the form would save. */
export function customerRowErrors(
  source: CustomerImportSource
): CustomerRowError[] {
  const phone = source.phone.trim();
  const email = source.email.trim();
  const errors = [
    nameError(source.name.trim()),
    phone === "" && email === ""
      ? { column: "contact" as const, message: CONTACT_REQUIRED_TEXT }
      : null,
    phone.length > MAX_CUSTOMER_PHONE_LENGTH
      ? { column: "phone" as const, message: PHONE_TOO_LONG }
      : null,
    emailError(email),
    source.notes.trim().length > MAX_CUSTOMER_NOTES_LENGTH
      ? { column: "notes" as const, message: NOTES_TOO_LONG }
      : null,
  ];
  return errors.filter((error) => error !== null);
}

function profileOf(
  source: CustomerImportSource
): NormalizedCustomerProfile | null {
  try {
    return normalizeCustomerProfile(source);
  } catch (error) {
    if (error instanceof InvalidCustomerProfileError) {
      return null;
    }
    throw error;
  }
}

/** What a store customer is compared by: the phone as typed, the e-mail in lower case. */
export interface ExistingCustomerContact {
  archived: boolean;
  email: string | null;
  phone: string | null;
}

export interface CustomerImportPlan {
  /** Rows the store already has by phone or e-mail: skipped. */
  existing: readonly CustomerExistingRow[];
  ignoredHeaders: readonly string[];
  /** Rows refused by a rule of the form, or repeated in the file. */
  refused: readonly CustomerRefusedRow[];
  /** The rows that go to the server, in the order of the file. */
  toSend: readonly CustomerImportRow[];
  /** The rows of the file under the header. */
  total: number;
}

function contactKeys(profile: NormalizedCustomerProfile): string[] {
  return [
    ...(profile.phone ? [`p:${profile.phone}`] : []),
    ...(profile.email ? [`e:${profile.email.toLowerCase()}`] : []),
  ];
}

function repeatedError(firstRowNumber: number): CustomerRowError {
  return {
    column: null,
    message: `Linha repetida: o telefone ou o e-mail é o mesmo da linha ${firstRowNumber}.`,
  };
}

/** Which of the store's customers a row matches: an active one before an archived one. */
function storeMatch(
  keys: readonly string[],
  store: ReadonlyMap<string, boolean>
): { archived: boolean } | null {
  const archivedStates = keys.flatMap((key) => {
    const archived = store.get(key);
    return archived === undefined ? [] : [archived];
  });
  if (archivedStates.length === 0) {
    return null;
  }
  return { archived: !archivedStates.includes(false) };
}

function storeKeys(
  customers: readonly ExistingCustomerContact[]
): Map<string, boolean> {
  const keys = new Map<string, boolean>();
  for (const customer of customers) {
    for (const key of [
      ...(customer.phone ? [`p:${customer.phone.trim()}`] : []),
      ...(customer.email ? [`e:${customer.email.trim().toLowerCase()}`] : []),
    ]) {
      keys.set(key, (keys.get(key) ?? true) && customer.archived);
    }
  }
  return keys;
}

export function planCustomerImport(
  read: Extract<CustomerFileRead, { kind: "ok" }>,
  customers: readonly ExistingCustomerContact[]
): CustomerImportPlan {
  const store = storeKeys(customers);
  const firstOfKey = new Map<string, number>();
  const existing: CustomerExistingRow[] = [];
  const refused: CustomerRefusedRow[] = [];
  const toSend: CustomerImportRow[] = [];
  for (const { extraCells, rowNumber, source } of read.rows) {
    const errors = customerRowErrors(source);
    if (extraCells) {
      errors.push({ column: null, message: EXTRA_CELLS });
    }
    const profile = errors.length === 0 ? profileOf(source) : null;
    if (profile === null) {
      refused.push({
        errors: errors.length > 0 ? errors : [unknownProblem()],
        rowNumber,
        source,
      });
      continue;
    }
    const keys = contactKeys(profile);
    const first = keys
      .map((key) => firstOfKey.get(key))
      .find((number) => number !== undefined);
    for (const key of keys) {
      if (!firstOfKey.has(key)) {
        firstOfKey.set(key, rowNumber);
      }
    }
    if (first !== undefined) {
      refused.push({ errors: [repeatedError(first)], rowNumber, source });
      continue;
    }
    const match = storeMatch(keys, store);
    if (match === null) {
      toSend.push({ profile, rowNumber, source });
    } else {
      existing.push({ ...match, profile, rowNumber, source });
    }
  }
  return {
    existing,
    ignoredHeaders: read.ignoredHeaders,
    refused,
    toSend,
    total: read.rows.length,
  };
}

function unknownProblem(): CustomerRowError {
  return { column: null, message: UNKNOWN_ROW_PROBLEM };
}

export function rowReason(row: CustomerRefusedRow): string {
  return row.errors.map((error) => error.message).join(" ");
}

/** What a row of the run has as an answer. */
export type CustomerRowResult =
  | { kind: "created" }
  /** A send the answer of which was lost went in: the store already had the customer. */
  | { kind: "repeated" }
  | { code: string | null; kind: "refused" };

/** What the texts and the CSV need of a run: the rows, their answers and the ones left out. */
export interface CustomerRunView {
  readonly results: ReadonlyMap<number, CustomerRowResult>;
  readonly rows: readonly CustomerImportRow[];
  readonly skipped: ReadonlySet<number>;
}

export interface CustomerImportSummary {
  entered: number;
  failed: number;
  pending: number;
  skipped: number;
}

export function summarizeCustomerImport(
  run: CustomerRunView
): CustomerImportSummary {
  const summary = { entered: 0, failed: 0, pending: 0, skipped: 0 };
  for (const row of run.rows) {
    if (run.skipped.has(row.rowNumber)) {
      summary.skipped += 1;
      continue;
    }
    const kind = run.results.get(row.rowNumber)?.kind;
    if (kind === "created" || kind === "repeated") {
      summary.entered += 1;
    } else if (kind === "refused") {
      summary.failed += 1;
    } else {
      summary.pending += 1;
    }
  }
  return summary;
}

export type FailedKind = "error" | "not_entered" | "unconfirmed";

export interface FailedRow {
  kind: FailedKind;
  reason: string;
  rowNumber: number;
  source: CustomerImportSource;
}

export const FAILED_KIND_LABELS: Record<FailedKind, string> = {
  error: "Erro",
  not_entered: "Não entrou",
  unconfirmed: "Não confirmada",
};

const REFUSED_BY_SERVER =
  "O Polaris recusou esta linha. Corrija o arquivo e tente novamente.";
const NOT_CONFIRMED =
  "Esta linha não foi confirmada. Confira na lista de clientes antes de enviar de novo.";

/** The rows that did not enter, for the table and the CSV of the result: what already existed is not a failure. */
export function customerFailedRows(
  plan: CustomerImportPlan,
  run: CustomerRunView | null
): FailedRow[] {
  const rows: FailedRow[] = plan.refused.map((row) => ({
    kind: "error",
    reason: rowReason(row),
    rowNumber: row.rowNumber,
    source: row.source,
  }));
  for (const row of run?.rows ?? []) {
    const kind = run?.results.get(row.rowNumber)?.kind;
    if (kind === "created" || kind === "repeated") {
      continue;
    }
    const unanswered = kind === undefined;
    rows.push({
      kind: unanswered ? "unconfirmed" : "not_entered",
      reason: unanswered ? NOT_CONFIRMED : REFUSED_BY_SERVER,
      rowNumber: row.rowNumber,
      source: row.source,
    });
  }
  return rows.sort((a, b) => a.rowNumber - b.rowNumber);
}

const ROW_HEADER = "Linha";
const REASON_HEADER = "Motivo";

/**
 * The CSV of the rows that did not enter, with the cells as they came and the reason, to fix and send again. Written
 * by the export's `csvRow`: a cell a spreadsheet would take as a formula (`=`, `+`, `-`, `@`) gets a leading
 * apostrophe, so opening the file never runs what a customer typed into a name or a note.
 */
export function customerFailedCsv(rows: readonly FailedRow[]): string {
  return csvFile(
    [
      ROW_HEADER,
      REASON_HEADER,
      ...CUSTOMER_IMPORT_COLUMNS.map(
        (column) => CUSTOMER_IMPORT_LABELS[column]
      ),
    ],
    rows.map((row) =>
      csvRow([
        row.rowNumber,
        row.reason,
        ...CUSTOMER_IMPORT_COLUMNS.map((column) => row.source[column]),
      ])
    )
  );
}

/** The template to download: only the four columns. No example row: one left in the file would become a customer. */
export function customerTemplateCsv(): string {
  return csvFile(
    CUSTOMER_IMPORT_COLUMNS.map((column) => CUSTOMER_IMPORT_LABELS[column]),
    []
  );
}

export type CustomerRowSituation = "enters" | "error" | "exists";

export interface CustomerTableRow {
  name: string;
  reason: string | null;
  rowNumber: number;
  situation: CustomerRowSituation;
}

export const CUSTOMER_SITUATION_LABELS: Record<CustomerRowSituation, string> = {
  enters: "Entra",
  error: "Erro",
  exists: "Já existe",
};

export const EXISTS_IN_PREVIEW =
  "Já existe um cliente com este telefone ou e-mail. Fica como está.";
export const EXISTS_ARCHIVED_IN_PREVIEW =
  "Já existe, arquivado, um cliente com este telefone ou e-mail. Fica como está.";

function nameOf(source: CustomerImportSource): string {
  return source.name.trim();
}

/** Every row of the file in the preview, in its order, with its mark and its reason. */
export function customerPreviewRows(
  plan: CustomerImportPlan
): CustomerTableRow[] {
  return [
    ...plan.refused.map((row) => ({
      name: nameOf(row.source),
      reason: rowReason(row),
      rowNumber: row.rowNumber,
      situation: "error" as const,
    })),
    ...plan.existing.map((row) => ({
      name: row.profile.name,
      reason: row.archived ? EXISTS_ARCHIVED_IN_PREVIEW : EXISTS_IN_PREVIEW,
      rowNumber: row.rowNumber,
      situation: "exists" as const,
    })),
    ...plan.toSend.map((row) => ({
      name: row.profile.name,
      reason: null,
      rowNumber: row.rowNumber,
      situation: "enters" as const,
    })),
  ].sort((a, b) => a.rowNumber - b.rowNumber);
}

/** The counts of the preview, one line each. */
export function customerPreviewCounts(plan: CustomerImportPlan): string[] {
  const lines = [
    `${formatQuantity(plan.total)} ${pluralWord(plan.total, "linha", "linhas")} no arquivo`,
    `${formatQuantity(plan.toSend.length)} ${pluralWord(plan.toSend.length, "vai ser criado", "vão ser criados")}`,
  ];
  const existing = plan.existing.length;
  if (existing > 0) {
    lines.push(
      `${formatQuantity(existing)} ${pluralWord(existing, "já existe (fica como está)", "já existem (ficam como estão)")}`
    );
  }
  const errors = plan.refused.length;
  if (errors > 0) {
    lines.push(
      `${formatQuantity(errors)} com erro (não ${pluralWord(errors, "entra", "entram")})`
    );
  }
  return lines;
}

export function customerNothingToImportText(plan: CustomerImportPlan): string {
  return plan.total === 0
    ? "O arquivo não tem nenhum cliente abaixo do cabeçalho."
    : "Nenhuma linha vai entrar. Confira os erros e os clientes que já existem abaixo.";
}

export function customerImportButtonLabel(count: number): string {
  return `Criar ${formatQuantity(count)} ${pluralWord(count, "cliente", "clientes")}`;
}

/** The pace of the run, from `IMPORT_CALL_INTERVAL_MS`, as a sentence before "Criar". */
export function customerDurationText(
  count: number,
  intervalMs: number
): string {
  const minutes = Math.max(1, Math.ceil((count * intervalMs) / 60_000));
  const unit = pluralWord(minutes, "minuto", "minutos");
  return `Criar ${formatQuantity(count)} ${pluralWord(count, "cliente", "clientes")} leva cerca de ${formatQuantity(minutes)} ${unit}. Deixe esta tela aberta. Se fechar, abra a mesma planilha de novo: quem já entrou não é repetido.`;
}

export function customerProgressTitle(count: number): string {
  return `Criando ${formatQuantity(count)} ${pluralWord(count, "cliente", "clientes")}…`;
}

export function customerProgressValueText(done: number, count: number) {
  return `${formatQuantity(done)} de ${formatQuantity(count)} ${pluralWord(count, "cliente", "clientes")}`;
}

/** "23 clientes entraram; 23 faltam." */
export function customerEnteredAndLeft(entered: number, left: number): string {
  return `${formatQuantity(entered)} ${pluralWord(entered, "cliente entrou", "clientes entraram")}; ${formatQuantity(left)} ${pluralWord(left, "falta", "faltam")}.`;
}

export interface CustomerResultTexts {
  existing: string | null;
  notEntered: string | null;
  title: string;
  unconfirmed: string | null;
}

function countLine(count: number, one: string, many: string): string | null {
  return count === 0
    ? null
    : `${formatQuantity(count)} ${pluralWord(count, one, many)}`;
}

export function customerResultTexts(
  plan: CustomerImportPlan,
  run: CustomerRunView | null
): CustomerResultTexts {
  const summary = run
    ? summarizeCustomerImport(run)
    : { entered: 0, failed: 0, pending: 0, skipped: 0 };
  const notEntered = countLine(
    plan.refused.length + summary.failed,
    "linha não entrou.",
    "linhas não entraram."
  );
  const unconfirmed = countLine(
    summary.pending + summary.skipped,
    "linha não foi confirmada: confira na lista de clientes antes de enviar de novo.",
    "linhas não foram confirmadas: confira na lista de clientes antes de enviar de novo."
  );
  const existing = countLine(
    plan.existing.length,
    "já estava na loja e ficou como estava.",
    "já estavam na loja e ficaram como estavam."
  );
  return {
    existing,
    notEntered,
    title:
      summary.entered === 0
        ? "Nenhum cliente foi criado."
        : `${formatQuantity(summary.entered)} ${pluralWord(summary.entered, "cliente criado", "clientes criados")}.`,
    unconfirmed,
  };
}

export function customerFailedCsvLabel(
  failed: readonly { kind: FailedKind }[]
): string {
  const count = failed.length;
  const check = failed.some((row) => row.kind === "unconfirmed");
  if (count === 1) {
    return check
      ? "Baixar a linha para conferir (CSV)"
      : "Baixar a linha que falhou (CSV)";
  }
  return check
    ? `Baixar as ${formatQuantity(count)} linhas para conferir (CSV)`
    : `Baixar as ${formatQuantity(count)} linhas que falharam (CSV)`;
}
