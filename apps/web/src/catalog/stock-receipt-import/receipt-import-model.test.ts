import { describe, expect, it, vi } from "vitest";
import {
  busyPauseText,
  nothingToImportText,
  pauseText,
} from "../product-import/import-model";
import {
  canSkipReceipt,
  IMPORT_MODE_OPTIONS,
  RECEIPT_INTRO,
  RECEIPT_RESEND_NOTE,
  type ReceiptPlan,
  receiptBusyPauseText,
  receiptButtonLabel,
  receiptCounts,
  receiptDurationText,
  receiptFailedCsv,
  receiptFailedRows,
  receiptPauseText,
  receiptPreviewRows,
  receiptResultTexts,
  receiptStopLabel,
  receiptTemplateCsv,
  skipReceiptTexts,
} from "./receipt-import-model";
import type { ReceiptRun, ReceiptSendResult } from "./receipt-send";

vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { receiveStock: vi.fn() } },
}));

const IMPORT_OR_PRODUCTS_ENTERED = /importa|produtos? entr/;

const SAME_FILE_SENTENCE =
  "Se o mesmo arquivo for enviado de novo no mesmo dia, o que já entrou não soma outra vez.";

function planRow(rowNumber: number, quantity = 3) {
  return {
    balanceAfter: 5 + quantity,
    balanceBefore: 5,
    commandId: `0199c2d0-0000-7000-8000-${String(rowNumber).padStart(12, "0")}`,
    productId: `0199c2d0-0000-7000-8000-${String(rowNumber).padStart(12, "0")}`,
    productName: `Produto ${rowNumber}`,
    quantity,
    rowNumber,
    source: {
      name: `Produto ${rowNumber}`,
      quantity: String(quantity),
      unitCost: "10,00",
    },
    unitCost: "10.00",
    variantId: `0199c2d0-0000-7000-9000-${String(rowNumber).padStart(12, "0")}`,
  };
}

const refusedRow = {
  errors: [
    { column: "name" as const, message: "Produto não encontrado" },
    { column: "quantity" as const, message: "Use um número inteiro." },
  ],
  rowNumber: 4,
  source: { name: " Fantasma ", quantity: "x", unitCost: "1" },
};

const plan: ReceiptPlan = {
  ignoredHeaders: [],
  ready: [planRow(2), planRow(3, 1000)],
  refused: [refusedRow],
  today: "2026-12-19",
  total: 3,
};

function runOf(
  results: [number, ReceiptSendResult["status"]][],
  extra: Partial<ReceiptRun> = {}
): ReceiptRun {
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
    results: new Map(
      results.map(([rowNumber, status]) => [
        rowNumber,
        {
          rowNumber,
          status,
          ...(status === "refused"
            ? { code: "inventory_cost_unavailable", message: "Sem custo." }
            : {}),
        },
      ])
    ),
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
    ...extra,
  };
}

describe("the choice of the first step", () => {
  it("offers products first, as the dialog always did, and the entry second", () => {
    expect(IMPORT_MODE_OPTIONS.map(([value, label]) => [value, label])).toEqual(
      [
        ["products", "Cadastrar produtos novos"],
        ["receipts", "Dar entrada em produtos que já existem"],
      ]
    );
  });
});

describe("the preview", () => {
  it("says, for each row that enters, the balance before, the quantity and the balance after", () => {
    const rows = receiptPreviewRows(plan);
    expect(rows.map((row) => [row.rowNumber, row.label, row.tone])).toEqual([
      [2, "Entra", "entered"],
      [3, "Entra", "entered"],
      [4, "Erro", "problem"],
    ]);
    expect(rows[0]?.reason).toBe("Saldo agora 5. Entram 3. Saldo depois 8.");
    expect(rows[1]?.reason).toBe(
      "Saldo agora 5. Entram 1.000. Saldo depois 1.005."
    );
    expect(rows[2]).toMatchObject({
      name: "Fantasma",
      reason: "Produto não encontrado Use um número inteiro.",
    });
  });

  it("counts the rows and labels the button with what will be sent", () => {
    expect(receiptCounts(plan)).toEqual([
      "3 linhas no arquivo",
      "2 vão entrar",
      "1 com erro (não entra)",
    ]);
    expect(receiptButtonLabel(1)).toBe("Dar entrada em 1 produto");
    expect(receiptButtonLabel(18)).toBe("Dar entrada em 18 produtos");
  });

  it("gives the time at the pace of the import, one line at a time", () => {
    expect(receiptDurationText(100)).toContain("cerca de 12 minutos");
    expect(receiptDurationText(1)).toContain("cerca de 1 minuto,");
  });
});

describe("the result", () => {
  it("says the entry of the rows that went in and the rows that did not", () => {
    const texts = receiptResultTexts(
      plan,
      runOf([
        [2, "received"],
        [3, "refused"],
      ])
    );
    expect(texts.title).toBe("Entrada em 1 produto.");
    expect(texts.notEntered).toBe("2 linhas não entraram.");
    expect(texts.repeated).toBeNull();
    expect(texts.resend).toContain(
      "corrija o arquivo baixado aqui e envie só ele"
    );
  });

  it("says why a second send of the same file did not add again, and sends a second equal reposition to the Estoque", () => {
    const texts = receiptResultTexts(
      { ...plan, refused: [] },
      runOf([
        [2, "repeated"],
        [3, "repeated"],
      ])
    );
    expect(texts.title).toBe(
      "Nenhuma entrada nova: este arquivo já tinha entrado hoje."
    );
    expect(texts.repeated).toBe(
      "2 linhas já tinham entrado com este mesmo arquivo hoje e não somaram de novo. Se é outra reposição igual, dê a entrada pelo Estoque."
    );
    expect(texts.notEntered).toBeNull();
    expect(texts.resend).toBeNull();
  });

  it("calls a row with no answer not confirmed, never an error", () => {
    const run = runOf([[2, "received"]]);
    run.skipped.add(3);
    const texts = receiptResultTexts({ ...plan, refused: [] }, run);
    expect(texts.unconfirmed).toBe(
      "1 linha não foi confirmada: confira o saldo no Estoque antes de dar a entrada de novo."
    );
    expect(texts.notEntered).toBeNull();
    expect(
      receiptFailedRows({ ...plan, refused: [] }, run).map((row) => row.kind)
    ).toEqual(["unconfirmed"]);
  });

  it("tells, with only rows not confirmed, that the same file sent again the same day is safe", () => {
    const texts = receiptResultTexts(
      { ...plan, refused: [] },
      runOf([[2, "received"]], { nextIndex: 1 })
    );
    expect(texts.notEntered).toBeNull();
    expect(texts.unconfirmed).toContain("confira o saldo no Estoque");
    expect(texts.sameFile).toBe(SAME_FILE_SENTENCE);
    expect(RECEIPT_RESEND_NOTE.startsWith(SAME_FILE_SENTENCE)).toBe(true);
    const mixed = receiptResultTexts(
      plan,
      runOf([[2, "received"]], { nextIndex: 1 })
    );
    expect(mixed.sameFile).toBe(SAME_FILE_SENTENCE);
    const none = receiptResultTexts({ ...plan, refused: [] }, null);
    expect(none.sameFile).toBeNull();
  });

  it("lists the rows that did not enter with the reason the server gave", () => {
    const failed = receiptFailedRows(
      plan,
      runOf([
        [2, "received"],
        [3, "refused"],
      ])
    );
    expect(failed.map((row) => [row.rowNumber, row.kind, row.reason])).toEqual([
      [3, "error", "Sem custo."],
      [4, "error", "Produto não encontrado Use um número inteiro."],
    ]);
  });

  it("leaves the row with no answer out of the file to send again: it may have entered, and another file would add it twice", () => {
    const run = runOf([[2, "received"]]);
    run.skipped.add(3);
    const failed = receiptFailedRows(plan, run);
    expect(failed.map((row) => row.kind)).toEqual(["unconfirmed", "error"]);
    expect(receiptFailedCsv(failed)).toBe(
      "\uFEFFNome;Quantidade;Custo de cada unidade\r\n Fantasma ;x;1\r\n"
    );
    expect(receiptResultTexts({ ...plan, refused: [] }, run).resend).toBeNull();
  });

  it("gives the CSV of the rows to send again with the three cells, as the person wrote them", () => {
    const csv = receiptFailedCsv(receiptFailedRows(plan, null));
    expect(csv).toBe(
      "\uFEFFNome;Quantidade;Custo de cada unidade\r\n Fantasma ;x;1\r\n"
    );
  });
});

describe("the words", () => {
  it("never says sincronizar, and the warning of a changed file is in the step of the file and in the result", () => {
    const everything = [
      RECEIPT_INTRO,
      RECEIPT_RESEND_NOTE,
      receiptDurationText(10),
      JSON.stringify(receiptResultTexts(plan, runOf([[2, "received"]]))),
      JSON.stringify(
        receiptResultTexts({ ...plan, refused: [] }, runOf([[2, "repeated"]]))
      ),
    ].join("\n");
    expect(everything.toLowerCase()).not.toContain("sincroniz");
    expect(RECEIPT_RESEND_NOTE).toContain(
      "um arquivo com qualquer linha mudada dá entrada de novo em todas"
    );
  });

  it("says the pause of an entry in products, one and many, never products that entered", () => {
    expect(receiptPauseText({ kind: "stopped" }, 1, 1)).toBe(
      "Entrada parada. 1 produto já teve entrada; 1 falta."
    );
    expect(receiptPauseText({ kind: "stopped" }, 23, 177)).toBe(
      "Entrada parada. 23 produtos já tiveram entrada; 177 faltam."
    );
    expect(receiptPauseText({ kind: "offline" }, 2, 3)).toBe(
      "Sem conexão. 2 produtos já tiveram entrada; 3 faltam."
    );
    expect(receiptPauseText({ kind: "interrupted" }, 0, 4)).toBe(
      "O Polaris não respondeu a esta linha. 0 produtos já tiveram entrada; 4 faltam."
    );
    const everything = [
      receiptPauseText({ kind: "stopped" }, 1, 1),
      receiptPauseText({ kind: "stopped" }, 5, 5),
      receiptBusyPauseText(Date.UTC(2026, 11, 19, 15, 30), "America/Sao_Paulo"),
      receiptStopLabel(1, false),
    ]
      .join("\n")
      .toLowerCase();
    expect(everything).not.toMatch(IMPORT_OR_PRODUCTS_ENTERED);
  });

  it("says the busy pause and the stop of an entry, and leaves the words of products as they are", () => {
    const resumeAt = Date.UTC(2026, 11, 19, 15, 30);
    expect(receiptBusyPauseText(resumeAt, "America/Sao_Paulo")).toBe(
      "O Polaris está ocupado. A entrada continua sozinha às 12:30."
    );
    expect(receiptStopLabel(resumeAt, false)).toBe("Parar a entrada");
    expect(receiptStopLabel(null, false)).toBe("Parar depois desta linha");
    expect(receiptStopLabel(null, true)).toBe("Parando depois desta linha…");
    expect(pauseText({ kind: "stopped" }, 1, 1)).toBe(
      "Importação parada. 1 produto entrou; 1 falta."
    );
    expect(pauseText({ kind: "stopped" }, 23, 177)).toBe(
      "Importação parada. 23 produtos entraram; 177 faltam."
    );
    expect(busyPauseText(resumeAt, "America/Sao_Paulo")).toBe(
      "O Polaris está ocupado. A importação continua sozinha às 12:30."
    );
  });

  it("has the template with the three columns of the entry and no row", () => {
    expect(receiptTemplateCsv()).toBe(
      "\uFEFFNome;Quantidade;Custo de cada unidade\r\n"
    );
  });
});

describe("leaving a row out", () => {
  it("offers it after a stop only when the run was at the longest pause, and says why the import stays off", () => {
    const run = runOf([]);
    expect(canSkipReceipt({ kind: "stopped" }, run)).toBe(false);
    expect(
      canSkipReceipt(
        { kind: "stopped" },
        { ...run, regime: { ...run.regime, lastPauseAtCeiling: true } }
      )
    ).toBe(true);
    const noRows: ReceiptPlan = { ...plan, ready: [], total: 0 };
    const allRefused: ReceiptPlan = { ...plan, ready: [], total: 3 };
    expect(nothingToImportText(noRows)).toBe(
      "O arquivo não tem linhas abaixo do cabeçalho."
    );
    expect(nothingToImportText(allRefused)).toBe(
      "Nenhuma linha do arquivo pode entrar."
    );
  });

  it("offers it after a row with no answer, and names the row to check in the Estoque", () => {
    const run = runOf([], { nextIndex: 1 });
    expect(canSkipReceipt({ kind: "interrupted" }, run)).toBe(true);
    expect(canSkipReceipt({ kind: "offline" }, run)).toBe(false);
    expect(skipReceiptTexts(run)).toEqual({
      button: "Pular a linha 3",
      help: "A linha 3 (Produto 3) não teve resposta do Polaris. Se pular, ela fica como não confirmada: confira o saldo no Estoque antes de dar a entrada de novo.",
    });
  });
});
