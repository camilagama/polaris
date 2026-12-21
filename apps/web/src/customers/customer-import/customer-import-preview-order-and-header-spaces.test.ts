import { describe, expect, it } from "vitest";
import {
  customerPreviewRows,
  planCustomerImport,
  readCustomerFile,
} from "./customer-import-model";

const encode = (text: string) => new TextEncoder().encode(text);

function planOf(
  text: string,
  existing: Parameters<typeof planCustomerImport>[1] = []
) {
  const read = readCustomerFile(encode(text));
  if (read.kind !== "ok") {
    throw new Error(`problem: ${read.problem}`);
  }
  return planCustomerImport(read, existing);
}

describe("a planilha com espaço no título das colunas", () => {
  it.each([
    ["espaço antes do asterisco", "Nome *;Telefone *"],
    ["espaço depois do asterisco", "Nome * ;Telefone * "],
    ["espaço antes e depois do título", "  Nome  ;  Telefone  "],
  ])("lê as colunas com %s", (_label, header) => {
    const plan = planOf(`${header}\nAna;11988887777\n`);
    expect(plan.refused).toEqual([]);
    expect(plan.toSend.map((row) => row.profile.name)).toEqual(["Ana"]);
  });
});

describe("a prévia da importação de clientes", () => {
  const HEADER = "Nome;Telefone;E-mail;Observações";

  it("lista as linhas na ordem do arquivo, misturando as que entram, as com erro e as que já existem", () => {
    const plan = planOf(
      `${HEADER}\nBia;11911111111;;\nCris;;;\nDani;11922222222;;\n`,
      [{ archived: false, email: "dani@x.com", phone: "11922222222" }]
    );
    expect(
      customerPreviewRows(plan).map((row) => [row.rowNumber, row.situation])
    ).toEqual([
      [2, "enters"],
      [3, "error"],
      [4, "exists"],
    ]);
  });

  it("mostra o nome da linha com erro sem os espaços em volta", () => {
    const plan = planOf(`${HEADER}\n  Ana  ;;;\n`);
    expect(customerPreviewRows(plan)[0]).toEqual(
      expect.objectContaining({ name: "Ana", situation: "error" })
    );
  });
});
