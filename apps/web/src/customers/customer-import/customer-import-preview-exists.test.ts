import { describe, expect, it } from "vitest";
import {
  type CustomerImportPlan,
  customerPreviewRows,
  EXISTS_ARCHIVED_IN_PREVIEW,
  planCustomerImport,
  readCustomerFile,
} from "./customer-import-model";

const encode = (text: string) => new TextEncoder().encode(text);
const HEADER = "Nome;Telefone;E-mail;Observações";

const EXISTS_ACTIVE_TEXT =
  "Já existe um cliente com este telefone ou e-mail. Fica como está.";

const store = [
  { archived: false, email: "ativa@x.com", phone: "11911111111" },
  { archived: true, email: "velha@x.com", phone: "11922222222" },
];

function readOk(bytes: Uint8Array) {
  const read = readCustomerFile(bytes);
  if (read.kind !== "ok") {
    throw new Error(`problem: ${read.problem}`);
  }
  return read;
}

function planOf(text: string): CustomerImportPlan {
  return planCustomerImport(readOk(encode(text)), store);
}

describe("preview reason of a row that already exists as an active customer", () => {
  it("says the plain text, not the archived one, when the phone is the active customer's", () => {
    const rows = customerPreviewRows(planOf(`${HEADER}\nA;11911111111;;\n`));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      reason: EXISTS_ACTIVE_TEXT,
      situation: "exists",
    });
    expect(rows[0]?.reason).not.toBe(EXISTS_ARCHIVED_IN_PREVIEW);
  });

  it("says the plain text when the phone is an archived one's and the e-mail an active one's", () => {
    const rows = customerPreviewRows(
      planOf(`${HEADER}\nA;11922222222;ativa@x.com;\n`)
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      reason: EXISTS_ACTIVE_TEXT,
      situation: "exists",
    });
    expect(rows[0]?.reason).not.toBe(EXISTS_ARCHIVED_IN_PREVIEW);
  });

  it("gives two different reasons, in the order of the rows, for an active and an archived match", () => {
    const rows = customerPreviewRows(
      planOf(`${HEADER}\nA;11911111111;;\nB;11922222222;;\n`)
    );
    expect(rows.map((row) => [row.rowNumber, row.reason])).toEqual([
      [2, EXISTS_ACTIVE_TEXT],
      [3, EXISTS_ARCHIVED_IN_PREVIEW],
    ]);
    expect(rows[0]?.reason).not.toBe(rows[1]?.reason);
  });
});
