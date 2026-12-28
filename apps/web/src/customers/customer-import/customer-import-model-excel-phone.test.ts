import { describe, expect, it } from "vitest";
import {
  customerPreviewRows,
  customerRowErrors,
  planCustomerImport,
  readCustomerFile,
} from "./customer-import-model";

const ABBREVIATED =
  "O Excel abreviou este telefone e parte dos dígitos se perdeu. Formate a coluna Telefone como Texto, digite o número de novo e salve a planilha.";
const HEADER = "Nome;Telefone;E-mail";

function planOf(...lines: string[]) {
  const read = readCustomerFile(
    new TextEncoder().encode([HEADER, ...lines].join("\n"))
  );
  if (read.kind !== "ok") {
    throw new Error(`problem: ${read.problem}`);
  }
  return planCustomerImport(read, []);
}

const errorsOfPhone = (phone: string) =>
  customerRowErrors({ email: "", name: "Ana", notes: "", phone });

describe("o telefone que o Excel abreviou", () => {
  it.each(["5,512E+12", "5.512E+12", "5,51199e+12", "5E+12", "  5,512E+12  "])(
    "recusa %j na coluna do telefone",
    (phone) => {
      expect(errorsOfPhone(phone)).toEqual([
        { column: "phone", message: ABBREVIATED },
      ]);
    }
  );

  it("não envia a linha, mesmo com e-mail válido nela", () => {
    const plan = planOf("Ana;5,512E+12;ana@x.com");

    expect(plan.toSend).toEqual([]);
    expect(plan.existing).toEqual([]);
    expect(customerPreviewRows(plan)).toEqual([
      { name: "Ana", reason: ABBREVIATED, rowNumber: 2, situation: "error" },
    ]);
  });

  it("dá o mesmo motivo às duas linhas iguais, sem falar em linha repetida", () => {
    const plan = planOf("Ana;5,512E+12;", "Bia;5,512E+12;");

    expect(customerPreviewRows(plan).map((row) => row.reason)).toEqual([
      ABBREVIATED,
      ABBREVIATED,
    ]);
  });

  it("deixa entrar as demais linhas da planilha", () => {
    const plan = planOf(
      "Ana;5,512E+12;ana@x.com",
      "Bia;11988887777;",
      "Caio;;ana@x.com"
    );

    expect(plan.toSend.map((row) => row.profile.name)).toEqual(["Bia", "Caio"]);
    expect(plan.refused.map((row) => row.rowNumber)).toEqual([2]);
  });

  it.each([
    "(11) 98888-7777",
    "+55 11 98888-7777",
    "11988887777",
    "5511999998888",
    "+5,512E+12",
    "5,512E+12 ramal 3",
    "Zap 5,512E+12",
    "5,512E12",
    "5,512E-12",
    "5.512,1E+12",
    "E+12",
  ])("deixa %j entrar como foi escrito", (phone) => {
    const plan = planOf(`Ana;${phone};`);

    expect(plan.toSend.map((row) => row.profile.phone)).toEqual([phone]);
    expect(plan.refused).toEqual([]);
  });
});
