import { describe, expect, it, vi } from "vitest";
import {
  customerFailedCsv,
  customerFailedRows,
  planCustomerImport,
  readCustomerFile,
} from "../customers/customer-import/customer-import-model";
import { failedImportCsv, failedImportRows } from "./product-import-failed-csv";
import { extraCellsMessage, previewImport } from "./product-import-rows";
import { receiptFailedRows } from "./stock-receipt-import/receipt-import-model";
import { previewReceipts } from "./stock-receipt-import/receipt-rows";

vi.mock("../lib/orpc", () => ({
  orpcClient: { inventory: { receiveStock: vi.fn() } },
}));

const SEMICOLON_TEXT =
  "A linha tem mais colunas que o cabeçalho. Confira se um valor com ponto e vírgula está entre aspas.";
const COMMA_TEXT =
  "A linha tem mais colunas que o cabeçalho. Confira se um valor com vírgula está entre aspas.";

const encode = (text: string) => new TextEncoder().encode(text);

/** Row 2 has one cell more than the header; row 3 is as long as it. */
function file(separator: string, rows: readonly (readonly string[])[]) {
  return encode(`${rows.map((row) => row.join(separator)).join("\n")}\n`);
}

function productsOf(separator: string) {
  const preview = previewImport(
    file(separator, [
      ["Nome", "Descrição"],
      ["Luva", "P", "M"],
      ["Gorro", "lã"],
    ]),
    []
  );
  if (preview.kind !== "ok") {
    throw new Error(preview.problem);
  }
  const failed = failedImportRows({
    duplicates: preview.duplicates,
    refused: preview.refused,
    run: null,
    sources: new Map(),
  });
  return {
    csv: failedImportCsv(failed),
    entering: preview.ready.map((row) => row.rowNumber),
    reasons: failed.map((row) => row.reason),
    refused: preview.refused.map((row) => [row.rowNumber, row.errors]),
  };
}

function customersOf(separator: string) {
  const read = readCustomerFile(
    file(separator, [
      ["Nome", "Telefone"],
      ["Ana", "11988887777", "sobra"],
      ["Bia", "11977776666"],
    ])
  );
  if (read.kind !== "ok") {
    throw new Error(read.problem);
  }
  const plan = planCustomerImport(read, []);
  const failed = customerFailedRows(plan, null);
  return {
    csv: customerFailedCsv(failed),
    entering: plan.toSend.map((row) => row.rowNumber),
    reasons: failed.map((row) => row.reason),
    refused: plan.refused.map((row) => [row.rowNumber, row.errors]),
  };
}

function receiptsOf(separator: string) {
  const preview = previewReceipts(
    file(separator, [
      ["Nome", "Quantidade", "Custo de cada unidade"],
      ["Caneca", "1", "10", "sobra"],
    ]),
    [],
    "2026-12-30"
  );
  if (preview.kind !== "ok") {
    throw new Error(preview.problem);
  }
  const failed = receiptFailedRows(
    {
      ignoredHeaders: preview.ignoredHeaders,
      ready: [],
      refused: preview.refused,
      today: "2026-12-30",
      total: preview.refused.length,
    },
    null
  );
  return {
    reasons: failed.map((row) => row.reason),
    refused: preview.refused.map((row) => [row.rowNumber, row.errors]),
  };
}

describe.each([
  ["ponto e vírgula", ";", SEMICOLON_TEXT],
  ["vírgula", ",", COMMA_TEXT],
])(
  "a row with more cells than the header, in a file separated by %s",
  (_name, separator, text) => {
    const refused = [[2, [{ column: null, message: text }]]];

    it("says so in Produtos, on the screen and in the file of the rows that did not enter", () => {
      const result = productsOf(separator);
      expect(result.refused).toEqual(refused);
      expect(result.entering).toEqual([3]);
      expect(result.reasons).toEqual([text]);
      expect(result.csv).toContain(text);
    });

    it("says so in Clientes, on the screen and in the file of the rows that did not enter", () => {
      const result = customersOf(separator);
      expect(result.refused).toEqual(refused);
      expect(result.entering).toEqual([3]);
      expect(result.reasons).toEqual([text]);
      expect(result.csv).toContain(text);
    });

    it("says so in the entry of stock, on the screen and in the rows that did not enter", () => {
      const result = receiptsOf(separator);
      expect(result.refused).toEqual(refused);
      expect(result.reasons).toEqual([text]);
    });
  }
);

describe("a file with no separator to know", () => {
  it("keeps the sentence of the comma", () => {
    expect(extraCellsMessage(null)).toBe(COMMA_TEXT);
  });
});
