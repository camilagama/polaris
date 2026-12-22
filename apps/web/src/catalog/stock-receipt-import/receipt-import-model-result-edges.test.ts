import { describe, expect, it, vi } from "vitest";
import {
  type ReceiptPlan,
  receiptFailedRows,
  receiptResultTexts,
} from "./receipt-import-model";
import type { ReceiptRun, ReceiptSendResult } from "./receipt-send";

vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { receiveStock: vi.fn() } },
}));

function planRow(rowNumber: number) {
  const id = String(rowNumber).padStart(12, "0");
  return {
    balanceAfter: 8,
    balanceBefore: 5,
    commandId: `0199c2d0-0000-7000-8000-${id}`,
    productId: `0199c2d0-0000-7000-8000-${id}`,
    productName: `Produto ${rowNumber}`,
    quantity: 3,
    rowNumber,
    source: {
      name: `Produto ${rowNumber}`,
      quantity: "3",
      unitCost: "10,00",
    },
    unitCost: "10.00",
    variantId: `0199c2d0-0000-7000-9000-${id}`,
  };
}

const plan: ReceiptPlan = {
  ignoredHeaders: [],
  ready: [planRow(2), planRow(3)],
  refused: [],
  today: "2026-12-19",
  total: 2,
};

function runOf(results: ReceiptSendResult[]): ReceiptRun {
  return {
    attempted: new Set(),
    importId: "i",
    lastSentAt: null,
    nextIndex: results.length,
    regime: {
      cutsAtCeiling: 0,
      lastPauseAtCeiling: false,
      pauses: 0,
      sendAfterCeiling: false,
      slowFor: 0,
    },
    results: new Map(results.map((result) => [result.rowNumber, result])),
    rows: plan.ready.map((row) => ({
      commandId: row.commandId,
      occurredOn: plan.today,
      productName: row.productName,
      quantity: row.quantity,
      rowNumber: row.rowNumber,
      unitCost: row.unitCost,
      variantId: row.variantId,
    })),
    skipped: new Set(),
  };
}

describe("the result when nothing entered", () => {
  it("says that no entry was given, not that the file had entered already", () => {
    const run = runOf([
      { code: "x", message: "Sem custo.", rowNumber: 2, status: "refused" },
      { code: "x", message: "Sem custo.", rowNumber: 3, status: "refused" },
    ]);
    expect(receiptResultTexts(plan, run).title).toBe(
      "Nenhuma entrada foi dada."
    );
    expect(receiptResultTexts(plan, run).repeated).toBeNull();
    expect(receiptResultTexts(plan, null).title).toBe(
      "Nenhuma entrada foi dada."
    );
  });
});

describe("a row the server refused without saying why", () => {
  it("gets the sentence of the refusal, not the one of a row with no answer", () => {
    const failed = receiptFailedRows(
      plan,
      runOf([
        { rowNumber: 2, status: "received" },
        { code: "refused", rowNumber: 3, status: "refused" },
      ])
    );
    expect(failed.map((row) => [row.rowNumber, row.kind, row.reason])).toEqual([
      [
        3,
        "error",
        "O Polaris recusou esta linha. Nada entrou nela. Corrija e envie de novo.",
      ],
    ]);
  });
});
