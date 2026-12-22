import type { CategoryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  NAME_LINE_BREAK,
  previewImport,
  spreadsheetDecimal,
} from "./product-import-rows";

const file = (text: string) => new TextEncoder().encode(text);

const categories = [
  {
    id: "0199c2d0-0000-7000-8000-0000000c0001",
    name: "Roupas",
    status: "active",
  },
] as const;

function okPreview(
  text: string,
  store: readonly Pick<CategoryReadModel, "id" | "name" | "status">[]
) {
  const result = previewImport(file(text), store);
  if (result.kind !== "ok") {
    throw new Error(result.problem);
  }
  return result;
}

describe("milhar em inglês com mais de um grupo", () => {
  it("1,234,567.89 tira todas as vírgulas", () => {
    expect(spreadsheetDecimal("1,234,567.89")).toEqual({
      kind: "ok",
      text: "1234567.89",
    });
  });

  it("o preço com dois grupos entra como valor, sem recusa", () => {
    const result = okPreview("Nome;Preço de tabela\nBoné;1,234,567.89\n", []);

    expect(result.refused).toEqual([]);
    expect(result.ready.map((row) => row.listPrice)).toEqual(["1234567.89"]);
  });
});

describe("o nome da categoria na célula, comparado sem espaço de borda", () => {
  it("tabulação ou quebra de linha na borda da célula não impede de achar a categoria", () => {
    const result = okPreview(
      'Nome;Categoria\nA;"Roupas\t"\nB;"Roupas\n"\nC;"\tRoupas"\n',
      categories
    );

    expect(result.ready.map((row) => row.categoryId)).toEqual([
      categories[0].id,
      categories[0].id,
      categories[0].id,
    ]);
    expect(result.categoryWarnings).toEqual([]);
  });

  it("espaços e tabulação entre as palavras valem um espaço só", () => {
    const store = [
      {
        id: "0199c2d0-0000-7000-8000-0000000c0002",
        name: "Roupas de Verão",
        status: "active",
      },
    ] as const;
    const result = okPreview('Nome;Categoria\nA;"Roupas\t de\fVerão"\n', store);

    expect(result.ready.map((row) => row.categoryId)).toEqual([store[0].id]);
  });
});

describe("categorias do mesmo nome na loja", () => {
  it("vale a primeira ativa, na ordem em que a loja as lista", () => {
    const store = [
      {
        id: "0199c2d0-0000-7000-8000-0000000c0010",
        name: "Roupas",
        status: "active",
      },
      {
        id: "0199c2d0-0000-7000-8000-0000000c0011",
        name: "ROUPAS",
        status: "active",
      },
    ] as const;
    const result = okPreview("Nome;Categoria\nA;roupas\n", store);

    expect(result.ready.map((row) => row.categoryId)).toEqual([store[0].id]);
  });
});

describe("nome com tabulação", () => {
  it("a linha é recusada com o aviso de quebra de linha e tabulação", () => {
    const result = okPreview('Nome\n"Camisa\tazul"\n', []);

    expect(result.ready).toEqual([]);
    expect(result.refused.map((row) => row.errors)).toEqual([
      [{ column: "name", message: NAME_LINE_BREAK }],
    ]);
  });
});
