import { importCsv } from "@polaris/domain/privacy/csv";
import { countText, pluralWord } from "../../lib/count-text";
import { stopAfterRowText } from "../../lib/import-stop-text";
import { formatQuantity } from "../../lib/format";
import { clockPartsInTimezone } from "../../lib/dates";
import {
  canSkipRow,
  type ImportPause,
  pauseLead,
} from "../product-import/import-model";
import { IMPORT_COLUMN_LABELS } from "../product-import-rows";
import { IMPORT_CALL_INTERVAL_MS } from "../product-import-send";
import { PRODUCT_NOT_FOUND, type ReceiptRefusedRow } from "./receipt-rows";
import {
  type ReceiptPlanRow,
  type ReceiptRun,
  summarizeReceipts,
} from "./receipt-send";

/**
 * What the second way of the "Importar planilha" says and decides, apart from React: the plan of a file of receipts
 * (what enters and what does not, nothing sent yet), the rows of the tables and the sentences of the preview and of
 * the result. The words are the Estoque's where there is one ("entrada", "saldo"), never "sincronizar".
 */

export type ImportMode = "products" | "receipts";

export const IMPORT_MODE_OPTIONS: ReadonlyArray<
  readonly [ImportMode, string, string]
> = [
  [
    "products",
    "Cadastrar produtos novos",
    "Cria os produtos que a loja ainda não tem.",
  ],
  [
    "receipts",
    "Dar entrada em produtos que já existem",
    "Soma a quantidade ao estoque de cada produto, com o custo de cada unidade.",
  ],
];

export const RECEIPT_INTRO =
  "Soma ao estoque de produtos que já existem, a partir de um arquivo CSV. Não muda nome nem preço, e não cria produto.";

export const RECEIPT_SAME_FILE_NOTE =
  "Se o mesmo arquivo for enviado de novo no mesmo dia, o que já entrou não soma outra vez.";

export const RECEIPT_RESEND_NOTE = `${RECEIPT_SAME_FILE_NOTE} Para corrigir linhas que não entraram, envie um arquivo só com elas: um arquivo com qualquer linha mudada dá entrada de novo em todas.`;

export const RECEIPT_TEMPLATE_NAME = "modelo-entrada-estoque.csv";

const RECEIPT_COLUMNS = ["name", "quantity", "unitCost"] as const;

/** The template to download: the three columns of the entry with the labels of the form, no example row. */
export function receiptTemplateCsv(): string {
  return importCsv.table(
    RECEIPT_COLUMNS.map((column) => IMPORT_COLUMN_LABELS[column]),
    []
  );
}

/** What a file of receipts becomes once the store was asked for its balances: nothing sent yet. */
export interface ReceiptPlan {
  ignoredHeaders: readonly string[];
  /** The rows that go to the server, with the id of the command of each, in the order of the file. */
  ready: readonly ReceiptPlanRow[];
  refused: readonly ReceiptRefusedRow[];
  /** The day of the store the plan was made on: the entries are dated with it, and it is in the ids. */
  today: string;
  /** The rows of the file under the header. */
  total: number;
}

export interface ReceiptTableRow {
  label: string;
  name: string;
  reason: string;
  rowNumber: number;
  tone: "entered" | "problem";
}

function refusalText(row: ReceiptRefusedRow): string {
  return row.errors.map((error) => error.message).join(" ");
}

/** What a ready row says in the preview: the balance it adds to, the quantity and the balance after. */
function entryText(row: ReceiptPlanRow): string {
  return `Saldo agora ${formatQuantity(row.balanceBefore)}. Entram ${formatQuantity(row.quantity)}. Saldo depois ${formatQuantity(row.balanceAfter)}.`;
}

/** Every row of the file in the preview, in its order, with its mark and its reason. */
export function receiptPreviewRows(plan: ReceiptPlan): ReceiptTableRow[] {
  return [
    ...plan.refused.map(
      (row): ReceiptTableRow => ({
        label: "Erro",
        name: row.source.name.trim(),
        reason: refusalText(row),
        rowNumber: row.rowNumber,
        tone: "problem",
      })
    ),
    ...plan.ready.map(
      (row): ReceiptTableRow => ({
        label: "Entra",
        name: row.productName,
        reason: entryText(row),
        rowNumber: row.rowNumber,
        tone: "entered",
      })
    ),
  ].sort((a, b) => a.rowNumber - b.rowNumber);
}

/** The counts of the preview, one line each. */
export function receiptCounts(plan: ReceiptPlan): string[] {
  const lines = [
    `${countText(plan.total, "linha", "linhas")} no arquivo`,
    countText(plan.ready.length, "vai entrar", "vão entrar"),
  ];
  if (plan.refused.length > 0) {
    const errors = plan.refused.length;
    lines.push(
      `${formatQuantity(errors)} com erro (não ${pluralWord(errors, "entra", "entram")})`
    );
  }
  return lines;
}

/** "Dar entrada em 46 produtos": the number is what will be sent. */
export function receiptButtonLabel(count: number): string {
  return `Dar entrada em ${countText(count, "produto", "produtos")}`;
}

const SECOND_MS = 1000;
const MINUTE_S = 60;

/** The time of the entry before it starts: one row at a time at the pace of the import, said as "cerca de". */
export function receiptDurationText(count: number): string {
  const minutes = Math.max(
    1,
    Math.ceil((count * IMPORT_CALL_INTERVAL_MS) / SECOND_MS / MINUTE_S)
  );
  return `Dar entrada em ${countText(count, "produto", "produtos")} leva cerca de ${countText(minutes, "minuto", "minutos")}, uma linha por vez, para não atrapalhar as vendas. Deixe esta tela aberta. Se fechar e abrir o mesmo arquivo no mesmo dia, o que já entrou não soma de novo.`;
}

export function receiptProgressTitle(count: number): string {
  return `Dando entrada em ${countText(count, "produto", "produtos")}…`;
}

/** "1 produto já teve entrada; 2 faltam.": counts products, like the progress bar; "entrou" is left out because it reads as a product created. */
function receiptEnteredAndLeft(entered: number, left: number): string {
  return `${countText(entered, "produto já teve entrada", "produtos já tiveram entrada")}; ${countText(left, "falta", "faltam")}.`;
}

/** What a paused entry says: the lead of the import of products, except for the stop, which is of the entry. */
export function receiptPauseText(
  pause: ImportPause,
  entered: number,
  left: number
): string {
  const lead = pause.kind === "stopped" ? "Entrada parada." : pauseLead(pause);
  return `${lead} ${receiptEnteredAndLeft(entered, left)}`;
}

export function receiptBusyPauseText(
  resumeAt: number,
  timeZone: string
): string {
  const hour = clockPartsInTimezone(new Date(resumeAt), timeZone).time;
  return `O Polaris está ocupado. A entrada continua sozinha às ${hour}.`;
}

export function receiptStopLabel(
  resumeAt: number | null,
  stopping: boolean
): string {
  if (resumeAt !== null) {
    return "Parar a entrada";
  }
  return stopAfterRowText(stopping);
}

/** Whether a paused run offers to leave the row out: as in the import of products. */
export function canSkipReceipt(pause: ImportPause, run: ReceiptRun): boolean {
  return canSkipRow(pause, run);
}

/** "Pular a linha N" and what it says above the buttons: the row stays not confirmed, so the balance is checked first. */
export function skipReceiptTexts(
  run: ReceiptRun
): { button: string; help: string } | null {
  const row = run.rows[run.nextIndex];
  if (row === undefined) {
    return null;
  }
  return {
    button: `Pular a linha ${row.rowNumber}`,
    help: `A linha ${row.rowNumber} (${row.productName}) não teve resposta do Polaris. Se pular, ela fica como não confirmada: confira o saldo no Estoque antes de dar a entrada de novo.`,
  };
}

type ReceiptFailedKind = "error" | "unconfirmed";

export interface ReceiptFailedRow {
  /** A row that did not enter but stays out of the file to send again. */
  heldBack?: boolean;
  kind: ReceiptFailedKind;
  name: string;
  reason: string;
  rowNumber: number;
  source: { name: string; quantity: string; unitCost: string };
}

const REFUSED_BY_SERVER =
  "O Polaris recusou esta linha. Nada entrou nela. Corrija e envie de novo.";
const NOT_ANSWERED =
  "Esta linha não foi confirmada. Confira o saldo no Estoque antes de dar a entrada de novo.";

/** What is known of a row that was to enter. */
type RowFate = "entered" | "refused" | "unconfirmed";

function fateOf(run: ReceiptRun | null, rowNumber: number): RowFate {
  const status = run?.results.get(rowNumber)?.status;
  if (status === undefined || run?.skipped.has(rowNumber)) {
    return "unconfirmed";
  }
  return status === "refused" ? "refused" : "entered";
}

/** In the result, a row of the product of an entering row says what happened to that one, not what the preview said. */
const REPEATED_REASON: Record<RowFate, (enteringRow: number) => string> = {
  entered: (enteringRow) =>
    `Linha repetida: a linha ${enteringRow}, do mesmo produto, já entrou. Se for outra compra, dê a entrada pelo Estoque`,
  refused: (enteringRow) =>
    `Linha repetida: o produto é o mesmo da linha ${enteringRow}, que também não entrou`,
  unconfirmed: (enteringRow) =>
    `Linha repetida: o produto é o mesmo da linha ${enteringRow}, que não foi confirmada. Confira o saldo no Estoque antes de dar a entrada desta`,
};

function refusedInPreview(
  row: ReceiptRefusedRow,
  run: ReceiptRun | null
): ReceiptFailedRow {
  const failed: ReceiptFailedRow = {
    kind: "error",
    name: row.source.name.trim(),
    reason: refusalText(row),
    rowNumber: row.rowNumber,
    source: row.source,
  };
  if (row.enteringRow === undefined) {
    return failed;
  }
  const fate = fateOf(run, row.enteringRow);
  // nothing of the product entered, so a row with its own error is still the one to correct
  if (fate === "refused" && !row.onlyRepeated) {
    return failed;
  }
  return {
    ...failed,
    // alone in a new file it would add again what entered or may have entered
    heldBack: fate !== "refused",
    reason: REPEATED_REASON[fate](row.enteringRow),
  };
}

/** The rows that did not enter, for the table and the CSV of the result: refused in the preview, by the server, or with no answer. */
export function receiptFailedRows(
  plan: ReceiptPlan,
  run: ReceiptRun | null
): ReceiptFailedRow[] {
  const failed = plan.refused.map((row) => refusedInPreview(row, run));
  if (run !== null) {
    const sources = new Map(plan.ready.map((row) => [row.rowNumber, row]));
    for (const sent of run.rows) {
      const ready = sources.get(sent.rowNumber);
      const fate = fateOf(run, sent.rowNumber);
      if (ready === undefined || fate === "entered") {
        continue;
      }
      const refused = fate === "refused";
      failed.push({
        kind: refused ? "error" : "unconfirmed",
        name: ready.productName,
        reason: refused
          ? (run.results.get(sent.rowNumber)?.message ?? REFUSED_BY_SERVER)
          : NOT_ANSWERED,
        rowNumber: sent.rowNumber,
        source: ready.source,
      });
    }
  }
  return failed.sort((a, b) => a.rowNumber - b.rowNumber);
}

/**
 * The rows to correct and send again: only the ones that surely did not enter and that cannot add again what entered or
 * may have entered. A row with no answer may have entered, and a file made of it gets other command ids, so sending it
 * again could add it twice: it is checked in the Estoque instead, and so is another row of its product.
 */
export function receiptRowsToSend(
  failed: readonly ReceiptFailedRow[]
): ReceiptFailedRow[] {
  return failed.filter((row) => row.kind === "error" && !row.heldBack);
}

export function receiptDownloadLabel(count: number): string {
  return count === 1
    ? "Baixar a linha para enviar de novo (CSV)"
    : `Baixar as ${formatQuantity(count)} linhas para enviar de novo (CSV)`;
}

/** The file to correct and send again: the three cells of each row. */
export function receiptFailedCsv(failed: readonly ReceiptFailedRow[]): string {
  return importCsv.table(
    RECEIPT_COLUMNS.map((column) => IMPORT_COLUMN_LABELS[column]),
    receiptRowsToSend(failed).map((row) => [
      row.source.name,
      row.source.quantity,
      row.source.unitCost,
    ])
  );
}

export interface ReceiptResultTexts {
  notEntered: string | null;
  /** Said with a product not found: one registered with its stock must leave the file, or it is added twice. */
  registered: string | null;
  /** Rows that were already in from an earlier send of the same file on the same day: the stock was not added again. */
  repeated: string | null;
  /** How to send again what did not enter (never the whole file). */
  resend: string | null;
  /** Said with a row not confirmed: sending the same file again the same day is safe. */
  sameFile: string | null;
  title: string;
  unconfirmed: string | null;
}

export function receiptResultTexts(
  plan: ReceiptPlan,
  run: ReceiptRun | null
): ReceiptResultTexts {
  const summary = run
    ? summarizeReceipts(run)
    : { entered: 0, failed: 0, pending: 0, repeated: 0 };
  const skipped = run?.skipped.size ?? 0;
  const unconfirmed = summary.pending + skipped;
  const notEntered = plan.refused.length + summary.failed - skipped;
  const toSend = receiptRowsToSend(receiptFailedRows(plan, run));
  const notFound = plan.refused.some((row) =>
    row.errors.some((error) => error.message === PRODUCT_NOT_FOUND)
  );
  let title = "Nenhuma entrada foi dada.";
  if (summary.entered > 0) {
    title = `Entrada em ${countText(summary.entered, "produto", "produtos")}.`;
  } else if (summary.repeated > 0) {
    title = "Nenhuma entrada nova: este arquivo já tinha entrado hoje.";
  }
  return {
    notEntered:
      notEntered === 0
        ? null
        : `${countText(notEntered, "linha não entrou", "linhas não entraram")}.`,
    registered: notFound
      ? "Se você cadastrou um produto já com o estoque, apague a linha dele do arquivo antes de enviar."
      : null,
    repeated:
      summary.repeated === 0
        ? null
        : `${countText(summary.repeated, "linha já tinha entrado", "linhas já tinham entrado")} com este mesmo arquivo hoje e não ${pluralWord(summary.repeated, "somou", "somaram")} de novo. Se é outra reposição igual, dê a entrada pelo Estoque.`,
    resend:
      toSend.length === 0
        ? null
        : "Para enviar de novo, corrija o arquivo baixado aqui e envie só ele: o arquivo inteiro com uma linha mudada dá entrada de novo nas que já entraram.",
    sameFile: unconfirmed === 0 ? null : RECEIPT_SAME_FILE_NOTE,
    title,
    unconfirmed:
      unconfirmed === 0
        ? null
        : `${countText(unconfirmed, "linha não foi confirmada", "linhas não foram confirmadas")}: confira o saldo no Estoque antes de dar a entrada de novo.`,
  };
}

export function receiptProgressValueText(done: number, count: number): string {
  return `${formatQuantity(done)} de ${countText(count, "produto", "produtos")}`;
}
