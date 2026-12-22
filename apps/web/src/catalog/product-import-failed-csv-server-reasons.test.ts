import { describe, expect, it } from "vitest";
import { failedImportRows } from "./product-import-failed-csv";
import { previewImport } from "./product-import-rows";
import { createImportRun } from "./product-import-send";

const file = (text: string) => new TextEncoder().encode(text);

let counter = 0;
const newId = () => {
  counter += 1;
  return `0199c2d0-0000-7000-8000-${String(counter).padStart(12, "0")}`;
};

function readyOf(text: string) {
  const result = previewImport(file(text), []);
  if (result.kind !== "ok") {
    throw new Error(result.problem);
  }
  return result;
}

function failedBy(
  field:
    | "category"
    | "description"
    | "listPrice"
    | "name"
    | "quantity"
    | "unitCost"
) {
  const result = readyOf("Nome\nBoné\n");
  const run = createImportRun(result.ready, newId);
  const [row] = run.rows;
  if (!row) {
    throw new Error("expected a row");
  }
  run.results.set(row.rowNumber, {
    field,
    reason: "refused",
    rowNumber: row.rowNumber,
    status: "invalid",
  });
  return failedImportRows({
    duplicates: [],
    refused: [],
    run,
    sources: new Map(result.ready.map((r) => [r.rowNumber, r.source])),
  });
}

describe("o motivo que o servidor dá a uma linha recusada, por campo", () => {
  it("categoria: a categoria saiu da loja depois da prévia", () => {
    expect(failedBy("category")).toMatchObject([
      {
        kind: "error",
        reason: "A categoria não está mais disponível.",
        rowNumber: 2,
      },
    ]);
  });

  it("nome: manda conferir e repete o limite de caracteres", () => {
    expect(failedBy("name")).toMatchObject([
      {
        kind: "error",
        reason: "Confira o nome. O nome pode ter até 200 caracteres.",
      },
    ]);
  });

  it("descrição: manda conferir e repete o limite de caracteres", () => {
    expect(failedBy("description")).toMatchObject([
      {
        kind: "error",
        reason:
          "Confira a descrição. A descrição pode ter até 5.000 caracteres.",
      },
    ]);
  });
});

describe("a linha que o servidor recusou por inteiro", () => {
  it("conflict: o motivo diz para corrigir o arquivo e a marca é de quem não entrou", () => {
    const result = readyOf("Nome\nBoné\n");
    const run = createImportRun(result.ready, newId);
    const [row] = run.rows;
    if (!row) {
      throw new Error("expected a row");
    }
    run.results.set(row.rowNumber, {
      reason: "product_import_conflict",
      rowNumber: row.rowNumber,
      status: "conflict",
    });

    const rows = failedImportRows({
      duplicates: [],
      refused: [],
      run,
      sources: new Map(result.ready.map((r) => [r.rowNumber, r.source])),
    });

    expect(rows.map((r) => [r.kind, r.reason])).toEqual([
      [
        "not_entered",
        "O Polaris recusou esta linha. Corrija o arquivo e tente novamente.",
      ],
    ]);
  });
});

describe("a linha recusada na prévia com mais de um erro", () => {
  it("junta os motivos com um espaço, cada um com o nome da coluna", () => {
    const result = previewImport(
      file("Nome;Preço de tabela;Quantidade\n;abc;xyz\n"),
      []
    );
    if (result.kind !== "ok") {
      throw new Error(result.problem);
    }

    const [row] = failedImportRows({
      duplicates: [],
      refused: result.refused,
      run: null,
      sources: new Map(),
    });

    expect(row?.kind).toBe("error");
    expect(row?.reason).toBe(
      "Nome: Informe o nome do produto. Preço de tabela: Informe um valor em reais, como 59,90. Quantidade: Informe quantos você tem, só com números. Ex.: 10."
    );
  });
});
