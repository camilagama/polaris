import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { MAX_INVENTORY_QUANTITY } from "@polaris/domain/inventory/inventory";
import { describe, expect, it } from "vitest";
import { fileProblemText } from "../product-import-rows";
import {
  PRODUCT_ARCHIVED,
  PRODUCT_HAS_VARIANTS,
  PRODUCT_NAME_TWICE,
  PRODUCT_NOT_FOUND,
  previewReceipts,
  RECEIPT_FILE_PROBLEM_MESSAGES,
  type ReceiptPreview,
  type ReceiptReadyRow,
  type ReceiptRefusedRow,
  rowRepeated,
} from "./receipt-rows";

const TODAY = "2026-12-19";
const HEADER = "Nome;Quantidade;Custo de cada unidade";
const POSITIVE_WHOLE = "Use um número inteiro maior que zero.";
const COST_REQUIRED =
  "Informe o custo de cada unidade: ele é obrigatório em todo recebimento.";
const COST_BLOCK =
  "Antes de receber, informe o custo das unidades que você já tem.";

let sequence = 0;

function balance(
  productName: string,
  overrides: Partial<{
    isDefaultVariant: boolean;
    movingAverageCost: string | null;
    productId: string;
    productStatus: "active" | "archived";
    quantity: number;
    values: InventoryBalanceEntryReadModel["values"];
  }> = {}
) {
  sequence += 1;
  const id = String(sequence).padStart(12, "0");
  return {
    isDefaultVariant: true,
    movingAverageCost: "10.00",
    productId: `0199c2d0-0000-7000-8000-${id}`,
    productName,
    productStatus: "active" as const,
    quantity: 5,
    values: [],
    variantId: `0199c2d0-0000-7000-9000-${id}`,
    version: 1,
    ...overrides,
  };
}

const camiseta = balance("Camiseta");
const caneca = balance("Caneca Azul", { movingAverageCost: null, quantity: 0 });
const velho = balance("Velho", { productStatus: "archived" });
const semCusto = balance("Sem custo", {
  movingAverageCost: null,
  quantity: 3,
});
const duploA = balance("Dupla");
const duploB = balance("dupla");
const productWithVariants = "0199c2d0-0000-7000-8000-00000000aaaa";
const tamanhoP = balance("Bolsa", {
  isDefaultVariant: false,
  productId: productWithVariants,
  values: [{ optionName: "size", optionValueName: "P" }],
});
const tamanhoM = balance("Bolsa", {
  isDefaultVariant: false,
  productId: productWithVariants,
  values: [{ optionName: "size", optionValueName: "M" }],
});
const cheio = balance("Cheio", { quantity: MAX_INVENTORY_QUANTITY - 2 });

const balances = [
  camiseta,
  caneca,
  velho,
  semCusto,
  duploA,
  duploB,
  tamanhoP,
  tamanhoM,
  cheio,
];

const file = (text: string) => new TextEncoder().encode(text);

function preview(text: string): Extract<ReceiptPreview, { kind: "ok" }> {
  const result = previewReceipts(file(text), balances, TODAY);
  if (result.kind !== "ok") {
    throw new Error(`expected a preview, got ${result.problem}`);
  }
  return result;
}

/** The only row of a file of one line, ready or refused. */
function oneRow(
  name: string,
  quantity: string,
  cost: string
): { ready: ReceiptReadyRow } | { refused: ReceiptRefusedRow } {
  const result = preview(`${HEADER}\n${name};${quantity};${cost}\n`);
  const [ready] = result.ready;
  if (ready) {
    return { ready };
  }
  const [refused] = result.refused;
  if (!refused) {
    throw new Error("the file gave no row");
  }
  return { refused };
}

function messages(row: ReturnType<typeof oneRow>): string[] {
  return "refused" in row ? row.refused.errors.map((e) => e.message) : [];
}

describe("quantity", () => {
  it.each([
    ["0", POSITIVE_WHOLE],
    ["-1", POSITIVE_WHOLE],
    ["1,5", POSITIVE_WHOLE],
    ["1.000", POSITIVE_WHOLE],
    ["", "Informe a quantidade recebida."],
    ["dez", POSITIVE_WHOLE],
  ])("refuses %j with the message of the Estoque", (quantity, message) => {
    expect(messages(oneRow("Camiseta", quantity, "10,00"))).toEqual([message]);
  });

  it("names the column of the error", () => {
    const row = oneRow("Camiseta", "0", "10,00");
    expect("refused" in row && row.refused.errors[0]?.column).toBe("quantity");
  });

  it("accepts a whole positive number and shows the balance before and after", () => {
    expect(oneRow("Camiseta", "12", "10,00")).toMatchObject({
      ready: { balanceAfter: 17, balanceBefore: 5, quantity: 12 },
    });
  });
});

describe("cost", () => {
  it("refuses an empty cost with the message of the Estoque", () => {
    expect(messages(oneRow("Camiseta", "1", ""))).toEqual([COST_REQUIRED]);
  });

  it.each([
    ["1.234,50", "1234.50"],
    ["R$ 12,30", "12.30"],
    ["12,3", "12.3"],
    ["7", "7"],
  ])("accepts %j as %j", (cost, expected) => {
    expect(oneRow("Camiseta", "1", cost)).toMatchObject({
      ready: { unitCost: expected },
    });
  });

  it("refuses an ambiguous dot, as the import of products does", () => {
    expect(messages(oneRow("Camiseta", "1", "1.234"))).toEqual([
      "Valor ambíguo: escreva 1234 ou 1.234,00 (a vírgula separa os centavos).",
    ]);
  });

  it("refuses a cost that is not a value", () => {
    expect(messages(oneRow("Camiseta", "1", "abc"))).toHaveLength(1);
  });

  it("refuses a balance above the limit", () => {
    expect(messages(oneRow("Cheio", "3", "1,00"))).toEqual([
      expect.stringContaining("O saldo não pode passar de"),
    ]);
    expect(oneRow("Cheio", "2", "1,00")).toHaveProperty("ready");
  });

  it("gives both messages when quantity and cost are wrong", () => {
    expect(messages(oneRow("Camiseta", "0", ""))).toEqual([
      POSITIVE_WHOLE,
      COST_REQUIRED,
    ]);
  });
});

describe("matching", () => {
  it("refuses a product that does not exist", () => {
    expect(messages(oneRow("Não existe", "1", "1,00"))).toEqual([
      PRODUCT_NOT_FOUND,
    ]);
  });

  it("refuses a name of two products", () => {
    expect(messages(oneRow("Dupla", "1", "1,00"))).toEqual([
      PRODUCT_NAME_TWICE,
    ]);
  });

  it("refuses a product with variants", () => {
    expect(messages(oneRow("Bolsa", "1", "1,00"))).toEqual([
      PRODUCT_HAS_VARIANTS,
    ]);
  });

  it("refuses a product whose only variant is not the default one", () => {
    const only = balance("Só uma", {
      isDefaultVariant: false,
      values: [{ optionName: "color", optionValueName: "Azul" }],
    });
    const result = previewReceipts(
      file(`${HEADER}\nSó uma;1;1,00\n`),
      [only],
      TODAY
    );
    expect(result).toMatchObject({
      refused: [{ errors: [{ message: PRODUCT_HAS_VARIANTS }] }],
    });
  });

  it("refuses an archived product", () => {
    expect(messages(oneRow("Velho", "1", "1,00"))).toEqual([PRODUCT_ARCHIVED]);
  });

  it("matches a name with a space at the end", () => {
    expect(oneRow("Camiseta ", "1", "1,00")).toHaveProperty("ready");
  });

  it("matches a name with another case", () => {
    expect(oneRow("cAMISETA", "1", "1,00")).toMatchObject({
      ready: { productName: "Camiseta", variantId: camiseta.variantId },
    });
  });

  it("refuses an empty name", () => {
    expect(messages(oneRow("", "1", "1,00"))).toEqual([
      "Informe o nome do produto.",
    ]);
  });

  it("gives no ready row for rows that cannot be matched", () => {
    const result = preview(
      `${HEADER}\nNão existe;1;1,00\nDupla;1;1,00\nBolsa;1;1,00\nVelho;1;1,00\n`
    );
    expect(result.ready).toEqual([]);
    expect(result.refused.map((row) => row.rowNumber)).toEqual([2, 3, 4, 5]);
  });
});

describe("cost of the units on hand", () => {
  it("refuses a variant with balance and no known cost", () => {
    expect(messages(oneRow("Sem custo", "1", "1,00"))).toEqual([COST_BLOCK]);
  });

  it("accepts a variant with no balance and no cost", () => {
    expect(oneRow("Caneca Azul", "4", "2,50")).toMatchObject({
      ready: { balanceAfter: 4, balanceBefore: 0 },
    });
  });
});

describe("repeated row", () => {
  it("refuses the second row of the same product, whatever the case", () => {
    const result = preview(
      `${HEADER}\nCamiseta;1;1,00\ncamiseta ;2;1,00\nCaneca Azul;3;1,00\n`
    );
    expect(result.ready.map((row) => row.rowNumber)).toEqual([2, 4]);
    expect(result.refused).toMatchObject([
      { errors: [{ message: rowRepeated(2) }], rowNumber: 3 },
    ]);
  });

  it("keeps the second row when the first one was refused", () => {
    const result = preview(`${HEADER}\nCamiseta;0;1,00\nCamiseta;2;1,00\n`);
    expect(result.ready.map((row) => row.rowNumber)).toEqual([3]);
    expect(result.refused.map((row) => row.rowNumber)).toEqual([2]);
  });
});

describe("the file", () => {
  it("reads the aliases of the import and leaves the other columns out", () => {
    const result = preview(
      'Produto,Qtd,Custo,Preço de tabela\nCamiseta,2,"1.234,50",9\n'
    );
    expect(result.ready).toMatchObject([{ quantity: 2, unitCost: "1234.50" }]);
    expect(result.ignoredHeaders).toEqual(["Preço de tabela"]);
  });

  it.each([
    [
      "Nome;Custo de cada unidade\nA;1\n",
      { problem: "missing_quantity_column" },
    ],
    ["Nome;Quantidade\nA;1\n", { problem: "missing_unit_cost_column" }],
    ["Quantidade;Custo\n1;1\n", { problem: "missing_name_column" }],
    [
      "Nome;Nome;Quantidade;Custo\nA;A;1;1\n",
      { problem: "repeated_column", repeatedHeaders: ["Nome", "Nome"] },
    ],
    ["", { problem: "empty" }],
  ] as const)("says what is missing in %j", (text, refusal) => {
    expect(previewReceipts(file(text), balances, TODAY)).toEqual({
      kind: "problem",
      ...refusal,
    });
    expect(fileProblemText(RECEIPT_FILE_PROBLEM_MESSAGES, refusal)).not.toBe(
      ""
    );
  });

  it("reads a file with only the header as no rows", () => {
    expect(preview(`${HEADER}\n`)).toMatchObject({ ready: [], refused: [] });
  });

  it("accepts a trailing empty cell", () => {
    expect(preview(`${HEADER}\nCamiseta;1;1,00;\n`).ready).toHaveLength(1);
  });

  it("refuses a row with more cells than the header", () => {
    const result = preview(`${HEADER}\nCamiseta;1;1,00;sobrou\n`);
    expect(result.refused).toMatchObject([
      { errors: [{ column: null }], rowNumber: 2 },
    ]);
  });
});
