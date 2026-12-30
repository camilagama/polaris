import { PRODUCT_IMPORT_BATCH_MAX_ROWS } from "@polaris/contracts";
import { MAX_INVENTORY_QUANTITY } from "@polaris/domain/inventory/inventory";
import {
  ITEM_REFUSALS,
  mapStockError,
} from "../../inventory/stock-command-model";
import { formatQuantity } from "../../lib/format";
import { orpcClient } from "../../lib/orpc";
import {
  isDefiniteRpcRejection,
  legalAcceptanceMessage,
  rpcErrorCode,
  rpcErrorReason,
} from "../../lib/rpc-error";
import { uuidv7 } from "../../lib/uuidv7";
import type { ImportRun } from "../product-import-send";
import { receiptCommandId } from "./receipt-command-id";
import type { ReceiptReadyRow } from "./receipt-rows";

/**
 * Sending the rows of a file of receipts: the engine of the import of products (`runImport`: one call at a time, the
 * pace, the pauses, the same row again after a lost answer) with `inventory.receiveStock` as the call. A receipt is
 * added to the balance, so the one thing that must never happen is the same entry going in twice: the command id of a
 * row is taken once, from the plan (`receiptCommandIds`, the same file on the same day of the store gives the same
 * ids), and lives in the row of the run. Sending a row again after a lost answer, or continuing a stopped run, goes
 * with that id, and the server answers `replayed` instead of adding again.
 */

export interface ReceiptSendRow {
  readonly commandId: string;
  /** The day of the store the plan was made on: it is in the command id, so it is the same on every send. */
  readonly occurredOn: string;
  readonly productName: string;
  readonly quantity: number;
  readonly rowNumber: number;
  readonly unitCost: string;
  readonly variantId: string;
}

export interface ReceiptSendResult {
  /** The refusal's reason (`rpcErrorReason`), or its code when there is no reason. */
  code?: string;
  /** What the Estoque says of this refusal. */
  message?: string;
  rowNumber: number;
  /** `repeated`: the server already had this command, the stock was not added again. */
  status: "received" | "refused" | "repeated";
}

export type ReceiptRun = ImportRun<ReceiptSendRow, ReceiptSendResult> & {
  /**
   * The command ids this run already sent once. A `replayed` answer to one of them is this run's own earlier send (its
   * answer was lost), so the entry is this run's; a `replayed` to an id it never sent is an earlier send of the same
   * file on the same day.
   */
  readonly attempted: Set<string>;
};

/** A row to send with the id of its command, taken once when the plan is made. */
export type ReceiptPlanRow = ReceiptReadyRow & { readonly commandId: string };

/** The ready rows with the id of the command of each one: the same file on the same day of the store, the same ids. */
export async function withCommandIds(input: {
  fileHash: string;
  organizationId: string;
  rows: readonly ReceiptReadyRow[];
  today: string;
}): Promise<ReceiptPlanRow[]> {
  return await Promise.all(
    input.rows.map(async (row) => ({
      ...row,
      commandId: await receiptCommandId({
        fileHash: input.fileHash,
        organizationId: input.organizationId,
        quantity: row.quantity,
        rowNumber: row.rowNumber,
        storeToday: input.today,
        unitCost: row.unitCost,
        variantId: row.variantId,
      }),
    }))
  );
}

/** A new run of the planned rows: no id is born here, so no send or continuation can change one. */
export function createReceiptRun(
  rows: readonly ReceiptPlanRow[],
  today: string,
  newId: () => string = uuidv7
): ReceiptRun {
  return {
    attempted: new Set(),
    importId: newId(),
    lastSentAt: null,
    nextIndex: 0,
    regime: {
      cutsAtCeiling: 0,
      lastPauseAtCeiling: false,
      pauses: 0,
      sendAfterCeiling: false,
      slowFor: 0,
    },
    results: new Map(),
    rows: rows.map((row) => ({
      commandId: row.commandId,
      occurredOn: today,
      productName: row.productName,
      quantity: row.quantity,
      rowNumber: row.rowNumber,
      unitCost: row.unitCost,
      variantId: row.variantId,
    })),
    skipped: new Set(),
  };
}

type ReceiveCall = (input: {
  commandId: string;
  commandVersion: 1;
  occurredOn: string;
  organizationId: string;
  quantity: number;
  unitCost: string;
  variantId: string;
}) => Promise<{ replayed: boolean }>;

const ROW_REFUSAL_CODES = new Set(["BAD_REQUEST", "CONFLICT", "NOT_FOUND"]);

/** Em Produtos a linha da planilha é uma variante, não o "item" do Estoque. */
const VARIANT_REFUSALS = new Map([
  [
    ITEM_REFUSALS.deleted,
    "O produto desta variante foi removido; o estoque não pode mais ser alterado.",
  ],
  [ITEM_REFUSALS.gone, "Esta variante não existe mais nesta loja."],
  [
    ITEM_REFUSALS.limit,
    `A quantidade ultrapassa o limite de ${formatQuantity(MAX_INVENTORY_QUANTITY)} unidades por variante. Reduza a quantidade.`,
  ],
]);

function rowRefusalText(error: unknown): string {
  const { message } = mapStockError("receive", error);
  return VARIANT_REFUSALS.get(message) ?? message;
}

/**
 * Whether an answer of the server is of this row alone (the entry was refused, nothing went in) and the run goes on
 * to the next. The session, the permission and the legal acceptance are not: they stop the run, as for products.
 */
function refusesOnlyTheRow(error: unknown): boolean {
  const code = rpcErrorCode(error);
  return (
    isDefiniteRpcRejection(error) &&
    code !== undefined &&
    ROW_REFUSAL_CODES.has(code) &&
    legalAcceptanceMessage(error) === undefined
  );
}

/**
 * `inventory.receiveStock` for the row of a slice (`PRODUCT_IMPORT_BATCH_MAX_ROWS` is 1), as the engine of the import
 * reads it. A refusal of the row is an answer; anything else (no answer, a 5xx, a 429, the session) is thrown for the
 * engine to treat as it does for products.
 */
export async function sendReceipts(
  input: {
    importId: string;
    organizationId: string;
    rows: readonly ReceiptSendRow[];
  },
  options: { attempted?: Set<string>; receive?: ReceiveCall } = {}
): Promise<{ results: ReceiptSendResult[] }> {
  const attempted = options.attempted ?? new Set<string>();
  const receive: ReceiveCall =
    options.receive ?? ((call) => orpcClient.inventory.receiveStock(call));
  const results: ReceiptSendResult[] = [];
  for (const row of input.rows.slice(0, PRODUCT_IMPORT_BATCH_MAX_ROWS)) {
    const sentBefore = attempted.has(row.commandId);
    attempted.add(row.commandId);
    try {
      // biome-ignore lint/performance/noAwaitInLoops: the slice is one row; the next goes only after its answer
      const answer = await receive({
        commandId: row.commandId,
        commandVersion: 1,
        occurredOn: row.occurredOn,
        organizationId: input.organizationId,
        quantity: row.quantity,
        unitCost: row.unitCost,
        variantId: row.variantId,
      });
      results.push({
        rowNumber: row.rowNumber,
        status: answer.replayed && !sentBefore ? "repeated" : "received",
      });
    } catch (error) {
      if (!refusesOnlyTheRow(error)) {
        throw error;
      }
      results.push({
        code: rpcErrorReason(error) ?? rpcErrorCode(error) ?? "refused",
        message: rowRefusalText(error),
        rowNumber: row.rowNumber,
        status: "refused",
      });
    }
  }
  return { results };
}

export interface ReceiptSummary {
  /** Added now: the balance moved. */
  entered: number;
  /** Refused by the server, or left out by `skipStuckRow`. */
  failed: number;
  /** Not answered yet: what a stopped run still has to send. */
  pending: number;
  /** Answered `replayed`: an earlier send of the same file on the same day had already added it. */
  repeated: number;
}

export function summarizeReceipts(run: ReceiptRun): ReceiptSummary {
  const summary: ReceiptSummary = {
    entered: 0,
    failed: 0,
    pending: 0,
    repeated: 0,
  };
  for (const row of run.rows) {
    if (run.skipped.has(row.rowNumber)) {
      summary.failed += 1;
      continue;
    }
    switch (run.results.get(row.rowNumber)?.status) {
      case "received":
        summary.entered += 1;
        break;
      case "repeated":
        summary.repeated += 1;
        break;
      case "refused":
        summary.failed += 1;
        break;
      default:
        summary.pending += 1;
    }
  }
  return summary;
}
