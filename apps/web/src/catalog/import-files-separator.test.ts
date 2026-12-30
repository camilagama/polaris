import { describe, expect, it, vi } from "vitest";
import {
  customerFailedCsv,
  customerTemplateCsv,
  readCustomerFile,
} from "../customers/customer-import/customer-import-model";
import { importTemplateCsv } from "./product-import/import-model";
import { decodeSpreadsheet, parseCsv } from "./product-import-csv";
import { failedImportCsv } from "./product-import-failed-csv";
import { previewImport } from "./product-import-rows";
import {
  receiptFailedCsv,
  receiptTemplateCsv,
} from "./stock-receipt-import/receipt-import-model";
import { previewReceipts } from "./stock-receipt-import/receipt-rows";

vi.mock("../lib/orpc", () => ({
  orpcClient: { inventory: { receiveStock: vi.fn() } },
}));

const encode = (text: string) => new TextEncoder().encode(text);

/** A file of the app read by the reader of the import: its separator and every cell, header first. */
function cellsOf(csv: string) {
  const decoded = decodeSpreadsheet(encode(csv));
  if (decoded.kind !== "ok") {
    throw new Error(decoded.kind);
  }
  const parsed = parseCsv(decoded.text);
  if (parsed.kind !== "ok") {
    throw new Error(parsed.kind);
  }
  return {
    rows: [parsed.header, ...parsed.records.map((record) => record.cells)],
    separator: parsed.separator,
  };
}

const PRODUCT = {
  category: "Casa; cozinha",
  description: 'Diz "oi", com ponto; e\nsegunda linha',
  listPrice: "10,50",
  name: "Caneca; 300 ml",
  quantity: "2",
  unitCost: "3",
};
const FORMULA_PRODUCT = {
  category: "@Casa",
  description: "=1+1;2",
  listPrice: "10",
  name: '=HYPERLINK("x";"y")',
  quantity: "-2",
  unitCost: "3",
};
const CUSTOMER = {
  email: "ana@exemplo.com",
  name: "Ana; filha",
  notes: 'Prefere "à tarde", ligar antes; portão\nazul',
  phone: "11 99999-0000",
};
const FORMULA_CUSTOMER = {
  email: "",
  name: "=Bia;1",
  notes: "@nota",
  phone: "+55 11 98888-0000",
};
const RECEIPT = {
  name: 'Fita; 3", azul\nlarga',
  quantity: "1,5",
  unitCost: "",
};
const FORMULA_RECEIPT = { name: "=Cola;2", quantity: "-1", unitCost: "4" };
const REASON = 'Confira o nome; ele tem "aspas", vírgula e\nquebra de linha.';

const productFailed = () =>
  failedImportCsv(
    [PRODUCT, FORMULA_PRODUCT].map((source, index) => ({
      kind: "error" as const,
      reason: REASON,
      rowNumber: index + 2,
      source,
    }))
  );
const receiptFailed = () =>
  receiptFailedCsv(
    [RECEIPT, FORMULA_RECEIPT].map((source, index) => ({
      kind: "error" as const,
      name: source.name,
      reason: REASON,
      rowNumber: index + 2,
      source,
    }))
  );
const customerFailed = () =>
  customerFailedCsv(
    [CUSTOMER, FORMULA_CUSTOMER].map((source, index) => ({
      kind: "error" as const,
      reason: REASON,
      rowNumber: index + 2,
      source,
    }))
  );

const QUOTED_REASON =
  '"Confira o nome; ele tem ""aspas"", vírgula e\nquebra de linha."';

describe("the six files of the imports are separated by semicolon", () => {
  it("writes the three templates with the header only", () => {
    expect(importTemplateCsv()).toBe(
      "\uFEFFNome;Preço de tabela;Quantidade;Custo de cada unidade;Categoria;Descrição\r\n"
    );
    expect(receiptTemplateCsv()).toBe(
      "\uFEFFNome;Quantidade;Custo de cada unidade\r\n"
    );
    expect(customerTemplateCsv()).toBe(
      "\uFEFFNome;Telefone;E-mail;Observações\r\n"
    );
  });

  it("writes the rows of Produtos that did not enter", () => {
    expect(productFailed()).toBe(
      [
        "\uFEFFNome;Preço de tabela;Quantidade;Custo de cada unidade;Categoria;Descrição;Linha;Motivo",
        `"Caneca; 300 ml";"10,50";2;3;"Casa; cozinha";"Diz ""oi"", com ponto; e\nsegunda linha";2;${QUOTED_REASON}`,
        `"'=HYPERLINK(""x"";""y"")";10;-2;3;'@Casa;"'=1+1;2";3;${QUOTED_REASON}`,
        "",
      ].join("\r\n")
    );
  });

  it("writes the rows of the stock entry that did not enter", () => {
    expect(receiptFailed()).toBe(
      [
        "\uFEFFNome;Quantidade;Custo de cada unidade",
        '"Fita; 3"", azul\nlarga";"1,5";',
        `"'=Cola;2";-1;4`,
        "",
      ].join("\r\n")
    );
  });

  it("writes the rows of Clientes that did not enter", () => {
    expect(customerFailed()).toBe(
      [
        "\uFEFFLinha;Motivo;Nome;Telefone;E-mail;Observações",
        `2;${QUOTED_REASON};"Ana; filha";11 99999-0000;ana@exemplo.com;"Prefere ""à tarde"", ligar antes; portão\nazul"`,
        `3;${QUOTED_REASON};"'=Bia;1";'+55 11 98888-0000;;'@nota`,
        "",
      ].join("\r\n")
    );
  });
});

describe("the app reads back the file it wrote", () => {
  it("gives Produtos every cell whole, in its column, the reason included", () => {
    const csv = productFailed();
    const { rows, separator } = cellsOf(csv);
    expect(separator).toBe(";");
    expect(rows.slice(1)).toEqual([
      [
        "Caneca; 300 ml",
        "10,50",
        "2",
        "3",
        "Casa; cozinha",
        'Diz "oi", com ponto; e\nsegunda linha',
        "2",
        REASON,
      ],
      [
        `'=HYPERLINK("x";"y")`,
        "10",
        "-2",
        "3",
        "'@Casa",
        "'=1+1;2",
        "3",
        REASON,
      ],
    ]);
    const preview = previewImport(encode(csv), []);
    if (preview.kind !== "ok") {
      throw new Error(preview.problem);
    }
    const sources = [...preview.ready, ...preview.refused]
      .sort((a, b) => a.rowNumber - b.rowNumber)
      .map((row) => row.source);
    expect(sources).toEqual([
      PRODUCT,
      {
        ...FORMULA_PRODUCT,
        category: "'@Casa",
        description: "'=1+1;2",
        name: `'=HYPERLINK("x";"y")`,
      },
    ]);
  });

  it("gives the stock entry every cell whole, in its column", () => {
    const preview = previewReceipts(encode(receiptFailed()), [], "2026-10-17");
    if (preview.kind !== "ok") {
      throw new Error(preview.problem);
    }
    expect(preview.refused.map((row) => row.source)).toEqual([
      RECEIPT,
      { ...FORMULA_RECEIPT, name: "'=Cola;2" },
    ]);
  });

  it("gives Clientes every cell whole, in its column, the reason included", () => {
    const csv = customerFailed();
    const { rows, separator } = cellsOf(csv);
    expect(separator).toBe(";");
    expect(rows.slice(1).map((cells) => cells[1])).toEqual([REASON, REASON]);
    const read = readCustomerFile(encode(csv));
    if (read.kind !== "ok") {
      throw new Error(read.problem);
    }
    expect(read.rows.map((row) => row.source)).toEqual([
      CUSTOMER,
      {
        ...FORMULA_CUSTOMER,
        name: "'=Bia;1",
        notes: "'@nota",
        phone: "'+55 11 98888-0000",
      },
    ]);
  });
});
