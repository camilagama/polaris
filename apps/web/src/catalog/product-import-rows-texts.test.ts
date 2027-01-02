import { describe, expect, it } from "vitest";
import {
  fileProblemText,
  IMPORT_FILE_PROBLEM_MESSAGES,
  type ImportFileProblem,
  type ImportPreview,
  previewImport,
} from "./product-import-rows";

const HEADER = "Nome;Preço de tabela;Quantidade;Custo de cada unidade";

const file = (text: string) => new TextEncoder().encode(text);

const FILE_PROBLEM_TEXTS = {
  empty: "O arquivo está vazio.",
  missing_name_column: 'O arquivo precisa de uma coluna "Nome".',
  too_large: "O arquivo passa de 1 MB. Divida em arquivos menores.",
  too_many_columns:
    "Uma linha tem mais de 50 colunas. Confira se o arquivo foi salvo como CSV.",
  too_many_rows: "O arquivo passa de 500 linhas. Divida em arquivos menores.",
  unclosed_quote:
    "Uma aspa abre e não fecha no arquivo. Confira se ele foi salvo como CSV.",
} as const satisfies Record<
  Exclude<ImportFileProblem, "repeated_column">,
  string
>;

function problemOf(bytes: Uint8Array) {
  const result = previewImport(bytes, []);
  if (result.kind !== "problem") {
    throw new Error("expected a problem of the file, got a preview");
  }
  return result;
}

function refusedMessages(text: string): string[] {
  const result: ImportPreview = previewImport(file(text), []);
  if (result.kind !== "ok") {
    throw new Error(`expected a preview, got ${result.problem}`);
  }
  return result.refused.flatMap((row) =>
    row.errors.map((error) => error.message)
  );
}

describe("what the shopkeeper reads when the whole file is refused", () => {
  it("has its own sentence for each of the 6 problems said without the file, with the limits written out", () => {
    expect(IMPORT_FILE_PROBLEM_MESSAGES).toEqual(FILE_PROBLEM_TEXTS);
    expect(new Set(Object.values(IMPORT_FILE_PROBLEM_MESSAGES)).size).toBe(6);
  });

  it.each<[string, ImportFileProblem, Uint8Array, string]>([
    ["an empty file", "empty", file(""), FILE_PROBLEM_TEXTS.empty],
    [
      "no Nome column",
      "missing_name_column",
      file("Preço;Quantidade\n1;2\n"),
      FILE_PROBLEM_TEXTS.missing_name_column,
    ],
    [
      "a column twice",
      "repeated_column",
      file("Nome;Produto\nA;B\n"),
      "As colunas “Nome” e “Produto” são o mesmo dado. Deixe só uma delas.",
    ],
    [
      "more than 1 MB",
      "too_large",
      new Uint8Array(1024 * 1024 + 1),
      FILE_PROBLEM_TEXTS.too_large,
    ],
    [
      "more than 500 rows",
      "too_many_rows",
      file(
        `Nome\n${Array.from({ length: 501 }, (_, i) => `P${i}`).join("\n")}`
      ),
      FILE_PROBLEM_TEXTS.too_many_rows,
    ],
    [
      "a quote that never closes",
      "unclosed_quote",
      file('Nome\n"A\n'),
      "Uma aspa abre na linha 2 e não fecha. Confira se o arquivo foi salvo como CSV.",
    ],
    [
      "a row of more than 50 columns",
      "too_many_columns",
      file(`Nome;Qtd\n${";".repeat(60)}\n`),
      "A linha 2 tem mais de 50 colunas. Confira se o arquivo foi salvo como CSV.",
    ],
  ])(
    "refuses %s with the sentence of its problem",
    (_label, problem, bytes, sentence) => {
      const result = problemOf(bytes);
      expect(result.problem).toBe(problem);
      expect(fileProblemText(IMPORT_FILE_PROBLEM_MESSAGES, result)).toBe(
        sentence
      );
    }
  );

  it("says in which row the quote never closes", () => {
    expect(problemOf(file('Nome\n"A\n'))).toEqual({
      kind: "problem",
      problem: "unclosed_quote",
      rowNumber: 2,
    });
  });
});

describe("what the shopkeeper reads when a row is refused", () => {
  const ROW_TEXTS = {
    ambiguous:
      "Valor ambíguo: escreva 1234 ou 1.234,00 (a vírgula separa os centavos).",
    extraCells:
      "A linha tem mais colunas que o cabeçalho. Confira se um valor com ponto e vírgula está entre aspas.",
    forbidden:
      "Tem um caractere que não pode ser usado (de controle ou que inverte o texto).",
    lineBreak: "O nome não pode ter quebra de linha nem tabulação.",
    tooLong: "O valor é longo demais.",
  } as const;

  it("says a name in several lines needs one line, not that a character is forbidden", () => {
    expect(refusedMessages('Nome\n"Bolsa\nazul"\n')).toEqual([
      ROW_TEXTS.lineBreak,
    ]);
  });

  it("says a control character is forbidden", () => {
    expect(refusedMessages("Nome\nBo\u0001né\n")).toEqual([
      ROW_TEXTS.forbidden,
    ]);
  });

  it("says a row has more cells than the header and hints at the quotes", () => {
    expect(refusedMessages("Nome;Descrição\nLuva;x;sobra\n")).toEqual([
      ROW_TEXTS.extraCells,
    ]);
  });

  it("says 1.234 is ambiguous and shows how to write it", () => {
    expect(refusedMessages(`${HEADER}\nA;1.234;;\n`)).toEqual([
      ROW_TEXTS.ambiguous,
    ]);
  });

  it("says a value is too long", () => {
    expect(refusedMessages(`${HEADER}\nA;${"1".repeat(65)};;\n`)).toEqual([
      ROW_TEXTS.tooLong,
    ]);
  });

  it("uses a different sentence for each of the 5 refusals", () => {
    expect(new Set(Object.values(ROW_TEXTS)).size).toBe(5);
  });
});
