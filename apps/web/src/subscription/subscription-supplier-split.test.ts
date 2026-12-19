import { describe, expect, it } from "vitest";
import { SUPPLIER_LINE, splitSupplierTaxId } from "./subscription-model";

describe("splitSupplierTaxId", () => {
  it("com o texto atual do fornecedor, as duas partes refazem a linha e o número começa em 'CNPJ '", () => {
    const { before, taxId } = splitSupplierTaxId(SUPPLIER_LINE);
    expect(before + taxId).toBe(SUPPLIER_LINE);
    expect(taxId.startsWith("CNPJ ")).toBe(true);
  });

  it("sem 'CNPJ ' na linha, ela inteira fica antes e o trecho do número é vazio", () => {
    const line =
      "Polaris, um produto de Agência Summit, inscrição 35.584.467/0001-00.";
    expect(splitSupplierTaxId(line)).toEqual({ before: line, taxId: "" });
  });
});
