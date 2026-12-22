import { describe, expect, it } from "vitest";
import { previewReceipts } from "./receipt-rows";

const TODAY = "2026-12-19";
const COST_REQUIRED =
  "Informe o custo de cada unidade: ele é obrigatório em todo recebimento.";
const NAME_REQUIRED = "Informe o nome do produto.";

const balances = [
  {
    isDefaultVariant: true,
    movingAverageCost: "10.00",
    productId: "0199c2d0-0000-7000-8000-000000000001",
    productName: "Camiseta",
    productStatus: "active" as const,
    quantity: 5,
    values: [],
    variantId: "0199c2d0-0000-7000-9000-000000000001",
    version: 1,
  },
];

const file = (text: string) => new TextEncoder().encode(text);

function refusedMessages(text: string): string[] {
  const result = previewReceipts(file(text), balances, TODAY);
  if (result.kind !== "ok") {
    throw new Error(`expected a preview, got ${result.problem}`);
  }
  expect(result.ready).toEqual([]);
  return result.refused.flatMap((row) =>
    row.errors.map((error) => error.message)
  );
}

describe("a line with fewer cells than the header", () => {
  it("takes the missing cost as empty, not as a value", () => {
    expect(
      refusedMessages("Nome;Quantidade;Custo de cada unidade\nCamiseta;3\n")
    ).toEqual([COST_REQUIRED]);
  });

  it("takes the missing name as empty, not as a name to look for", () => {
    expect(
      refusedMessages("Quantidade;Custo de cada unidade;Nome\n3;10\n")
    ).toEqual([NAME_REQUIRED]);
  });
});

describe("a file that cannot be read", () => {
  it("names the line of an unclosed quote and has no line for an empty file", () => {
    expect(
      previewReceipts(
        file('Nome;Quantidade;Custo de cada unidade\n"Camiseta;3;10\n'),
        balances,
        TODAY
      )
    ).toStrictEqual({
      kind: "problem",
      problem: "unclosed_quote",
      rowNumber: 2,
    });
    expect(previewReceipts(file(""), balances, TODAY)).toStrictEqual({
      kind: "problem",
      problem: "empty",
    });
  });
});
