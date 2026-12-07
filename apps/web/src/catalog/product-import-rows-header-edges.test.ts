import {
  MAX_PRODUCT_DESCRIPTION_LENGTH,
  MAX_PRODUCT_NAME_LENGTH,
} from "@polaris/domain/catalog/product";
import { describe, expect, it } from "vitest";
import { previewImport, spreadsheetDecimal } from "./product-import-rows";

const file = (text: string) => new TextEncoder().encode(text);

function readyNames(text: string): string[] {
  const result = previewImport(file(text), []);
  if (result.kind !== "ok") {
    throw new Error(`expected a preview, got ${result.problem}`);
  }
  return result.ready.map((row) => row.name);
}

const REST =
  ";Preço de tabela;Quantidade;Custo de cada unidade\nCaneca;10,00;1;5,00";

describe("a column header the way a spreadsheet leaves it", () => {
  it("reads the name column when a space follows the colon", () => {
    expect(readyNames(`Nome: ${REST}`)).toEqual(["Caneca"]);
  });

  it("reads the name column when a space comes before the colon", () => {
    expect(readyNames(`Nome :${REST}`)).toEqual(["Caneca"]);
  });

  it("reads the name column with asterisks and spaces around the mark", () => {
    expect(readyNames(`Nome * ${REST}`)).toEqual(["Caneca"]);
  });
});

describe("a money cell with spaces around it", () => {
  it("takes the currency mark off after leading spaces", () => {
    expect(spreadsheetDecimal("  R$ 12,50")).toEqual({
      kind: "ok",
      text: "12,50",
    });
  });

  it("reads thousands in a cell with spaces on both sides", () => {
    expect(spreadsheetDecimal(" 1.234,50 ")).toEqual({
      kind: "ok",
      text: "1234,50",
    });
    expect(spreadsheetDecimal(" 1,234.50 ")).toEqual({
      kind: "ok",
      text: "1234.50",
    });
  });

  it("still calls an ambiguous value ambiguous when spaces surround it", () => {
    expect(spreadsheetDecimal(" 1.234 ")).toEqual({ kind: "ambiguous" });
  });
});

describe("the headers and names of a file with spaces around them", () => {
  it("lists a header the import does not know without the spaces around it, and not a blank one", () => {
    const result = previewImport(
      file(
        " Cor ;Nome; ;Preço de tabela;Quantidade;Custo de cada unidade\n;Caneca;;10,00;1;5,00"
      ),
      []
    );
    if (result.kind !== "ok") {
      throw new Error(`expected a preview, got ${result.problem}`);
    }
    expect(result.ignoredHeaders).toEqual(["Cor"]);
  });

  it("shows an alias header without the spaces around it", () => {
    const result = previewImport(
      file(
        " Produto ;Preço de tabela;Quantidade;Custo de cada unidade\nCaneca;10,00;1;5,00"
      ),
      []
    );
    if (result.kind !== "ok") {
      throw new Error(`expected a preview, got ${result.problem}`);
    }
    expect(result.aliasedHeaders).toEqual([
      { column: "name", header: "Produto" },
    ]);
  });

  it("measures a name without the spaces around it against the limit", () => {
    const name = "a".repeat(MAX_PRODUCT_NAME_LENGTH);
    expect(readyNames(`Nome${REST.replace("Caneca", `  ${name}  `)}`)).toEqual([
      name,
    ]);
  });

  it("measures a description without the spaces around it against the limit", () => {
    const description = "d".repeat(MAX_PRODUCT_DESCRIPTION_LENGTH);
    const result = previewImport(
      file(
        `Nome;Descrição;Preço de tabela;Quantidade;Custo de cada unidade\nCaneca;  ${description}  ;10,00;1;5,00`
      ),
      []
    );
    if (result.kind !== "ok") {
      throw new Error(`expected a preview, got ${result.problem}`);
    }
    expect(result.ready.map((row) => row.description)).toEqual([description]);
  });
});
