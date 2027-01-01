import { describe, expect, it } from "vitest";
import { AMBIGUOUS_VALUE, previewImport } from "./product-import-rows";
import { previewReceipts } from "./stock-receipt-import/receipt-rows";

const file = (text: string) => new TextEncoder().encode(text);

const balance = {
  isDefaultVariant: true,
  movingAverageCost: "10.00",
  productId: "0199c2d0-0000-7000-8000-000000000001",
  productName: "Camiseta",
  productStatus: "active" as const,
  quantity: 5,
  values: [],
  variantId: "0199c2d0-0000-7000-9000-000000000001",
  version: 1,
};

function importedProduct(cost: string) {
  const result = previewImport(
    file(`Nome;Quantidade;Custo de cada unidade\nBolsa;2;${cost}\n`),
    []
  );
  if (result.kind !== "ok") {
    throw new Error(result.problem);
  }
  return {
    errors: result.refused.flatMap((row) => row.errors),
    unitCosts: result.ready.map((row) => row.initialStock?.unitCost),
  };
}

function importedReceipt(cost: string) {
  const result = previewReceipts(
    file(`Nome;Quantidade;Custo de cada unidade\nCamiseta;2;${cost}\n`),
    [balance],
    "2026-12-19"
  );
  if (result.kind !== "ok") {
    throw new Error(result.problem);
  }
  return {
    errors: result.refused.flatMap((row) => row.errors),
    unitCosts: result.ready.map((row) => row.unitCost),
  };
}

// a spreadsheet hands the form's rule its own text: a value it read must not become "thousands" after the comma
describe.each([
  ["de produtos", importedProduct],
  ["de entrada", importedReceipt],
])("o custo na planilha %s", (_name, imported) => {
  it("recusa 1.234 com o texto da planilha", () => {
    expect(imported("1.234")).toEqual({
      errors: [{ column: "unitCost", message: AMBIGUOUS_VALUE }],
      unitCosts: [],
    });
  });

  it.each([
    ["12,345", "12.345"],
    ["4.500,00", "4500.00"],
    ['"1,234.567"', "1234.567"],
  ])("aceita %s como %s", (cost, value) => {
    expect(imported(cost)).toEqual({ errors: [], unitCosts: [value] });
  });
});
