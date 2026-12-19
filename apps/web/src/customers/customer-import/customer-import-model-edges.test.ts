import { describe, expect, it } from "vitest";
import { IMPORT_MAX_BYTES } from "../../catalog/product-import-csv";
import {
  type CustomerImportPlan,
  type CustomerRowResult,
  customerFailedCsvLabel,
  customerFailedRows,
  customerNothingToImportText,
  customerPreviewCounts,
  customerResultTexts,
  customerRowErrors,
  planCustomerImport,
  readCustomerFile,
  readCustomerFileBytes,
  summarizeCustomerImport,
} from "./customer-import-model";

const encode = (text: string) => new TextEncoder().encode(text);
const HEADER = "Nome;Telefone;E-mail;Observações";

function planOf(
  text: string,
  existing: Parameters<typeof planCustomerImport>[1] = []
): CustomerImportPlan {
  const read = readCustomerFile(encode(text));
  if (read.kind !== "ok") {
    throw new Error(`problem: ${read.problem}`);
  }
  return planCustomerImport(read, existing);
}

const source = (
  own: Partial<Record<"email" | "name" | "notes" | "phone", string>>
) => ({
  email: "",
  name: "Ana",
  notes: "",
  phone: "1",
  ...own,
});

describe("the edge of each limit of a row", () => {
  it("takes a phone of 40 characters and refuses one of 41", () => {
    expect(customerRowErrors(source({ phone: "1".repeat(40) }))).toEqual([]);
    expect(
      customerRowErrors(source({ phone: "1".repeat(41) })).map((e) => e.column)
    ).toEqual(["phone"]);
  });

  it("takes notes of 2000 characters, with or without spaces around them, and refuses 2001", () => {
    expect(customerRowErrors(source({ notes: "n".repeat(2000) }))).toEqual([]);
    expect(
      customerRowErrors(source({ notes: `  ${"n".repeat(2000)}  ` }))
    ).toEqual([]);
    expect(
      customerRowErrors(source({ notes: "n".repeat(2001) })).map(
        (e) => e.column
      )
    ).toEqual(["notes"]);
  });

  it("does not take the spaces around an e-mail as part of it", () => {
    expect(
      customerRowErrors(source({ email: "  ana@x.com  ", phone: "" }))
    ).toEqual([]);
    const plan = planOf(`${HEADER}\nAna;;  ana@x.com  ;\n`);
    expect(plan.refused).toEqual([]);
    expect(plan.toSend[0]?.profile.email).toBe("ana@x.com");
  });

  it("reads a file of exactly 1 MB and not one byte more", async () => {
    const read = (size: number) =>
      readCustomerFileBytes({
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(size)),
        size,
      });
    expect(await read(IMPORT_MAX_BYTES)).toBeInstanceOf(Uint8Array);
    expect(await read(IMPORT_MAX_BYTES + 1)).toBeNull();
  });
});

describe("the columns a file needs, and the cells of a row", () => {
  it("takes a file with only a Telefone column, or only an E-mail column", () => {
    expect(planOf("Nome;Telefone\nAna;11988887777\n").toSend).toHaveLength(1);
    expect(planOf("Nome;E-mail\nAna;ana@x.com\n").toSend).toHaveLength(1);
  });

  it("takes a row that ends before the last column as having it empty", () => {
    const plan = planOf(`${HEADER}\nAna;11988887777\n`);
    expect(plan.refused).toEqual([]);
    expect(plan.toSend[0]?.profile).toEqual({
      email: null,
      name: "Ana",
      notes: null,
      phone: "11988887777",
    });
  });

  it("does not take blank cells after the last column as a value left over", () => {
    const plan = planOf(`${HEADER}\nAna;11988887777;;;   \n`);
    expect(plan.refused).toEqual([]);
    expect(plan.toSend).toHaveLength(1);
  });
});

describe("a customer of the store written with spaces or capitals", () => {
  it("matches the phone and the e-mail of the store without the spaces around them and in any case", () => {
    const store = [
      { archived: false, email: null, phone: " 11911111111 " },
      { archived: false, email: " ATIVA@X.COM ", phone: null },
    ];
    const plan = planOf(
      `${HEADER}\nA;11911111111;;\nB;;ativa@x.com;\nC;11933333333;;\n`,
      store
    );
    expect(plan.existing.map((row) => row.rowNumber)).toEqual([2, 3]);
    expect(plan.toSend.map((row) => row.rowNumber)).toEqual([4]);
  });

  it("says the first row of the file in every row that repeats it, not the one before", () => {
    const plan = planOf(
      `${HEADER}\nAna;11988887777;;\nAna 2;11988887777;;\nAna 3;11988887777;;\n`
    );
    expect(
      plan.refused.map((row) => [row.rowNumber, row.errors[0]?.message])
    ).toEqual([
      [3, "Linha repetida: o telefone ou o e-mail é o mesmo da linha 2."],
      [4, "Linha repetida: o telefone ou o e-mail é o mesmo da linha 2."],
    ]);
  });
});

describe("the result of a run that did not end", () => {
  const plan = planOf(`${HEADER}\nA;1;;\nB;2;;\nC;3;;\nD;4;;\n`);
  const rows = plan.toSend.map((row, index) => ({
    ...row,
    commandId: `c${index}`,
    customerId: `u${index}`,
  }));
  const results = new Map<number, CustomerRowResult>([
    [2, { kind: "repeated" }],
    [3, { code: "BAD_REQUEST", kind: "refused" }],
  ]);
  const run = { results, rows, skipped: new Set([4]) };

  it("counts a repeated row as entered and a row left out as left out, apart from the pending", () => {
    expect(summarizeCustomerImport(run)).toEqual({
      entered: 1,
      failed: 1,
      pending: 1,
      skipped: 1,
    });
    expect(
      summarizeCustomerImport({ ...run, skipped: new Set<number>() })
    ).toMatchObject({ pending: 2, skipped: 0 });
  });

  it("tells the refused rows from the ones not answered, and does not list the repeated one", () => {
    const failed = customerFailedRows(plan, run);
    expect(failed.map((row) => [row.rowNumber, row.kind])).toEqual([
      [3, "not_entered"],
      [4, "unconfirmed"],
      [5, "unconfirmed"],
    ]);
    expect(failed[0]?.reason).toContain("recusou");
    expect(failed[1]?.reason).toContain("não foi confirmada");
  });

  it("says a row left out was not confirmed, as it does of one that got no answer", () => {
    const only = {
      results: new Map<number, CustomerRowResult>(),
      rows: rows.slice(0, 1),
      skipped: new Set([2]),
    };
    expect(customerResultTexts(plan, only).unconfirmed).toBe(
      "1 linha não foi confirmada: confira na lista de clientes antes de enviar de novo."
    );
    expect(customerResultTexts(plan, run).title).toBe("1 cliente criado.");
  });
});

describe("the words of the preview", () => {
  it("does not say 'já existe' when no customer of the file exists", () => {
    expect(customerPreviewCounts(planOf(`${HEADER}\nA;1;;\n`))).toEqual([
      "1 linha no arquivo",
      "1 vai ser criado",
    ]);
  });

  it("says no row will enter, not that the file is empty, when the only row has an error", () => {
    const plan = planOf(`${HEADER}\nA;;;\n`);
    expect(plan.total).toBe(1);
    expect(customerNothingToImportText(plan)).toBe(
      "Nenhuma linha vai entrar. Confira os erros e os clientes que já existem abaixo."
    );
    expect(customerNothingToImportText(planOf(`${HEADER}\n`))).toBe(
      "O arquivo não tem nenhum cliente abaixo do cabeçalho."
    );
  });

  it("names the download of the rows that failed, for one row or many, and 'para conferir' when one was not confirmed", () => {
    expect(customerFailedCsvLabel([{ kind: "error" }])).toBe(
      "Baixar a linha que falhou (CSV)"
    );
    expect(customerFailedCsvLabel([{ kind: "unconfirmed" }])).toBe(
      "Baixar a linha para conferir (CSV)"
    );
    expect(
      customerFailedCsvLabel([{ kind: "error" }, { kind: "not_entered" }])
    ).toBe("Baixar as 2 linhas que falharam (CSV)");
    expect(
      customerFailedCsvLabel([{ kind: "error" }, { kind: "unconfirmed" }])
    ).toBe("Baixar as 2 linhas para conferir (CSV)");
  });
});
