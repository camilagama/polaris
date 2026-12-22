import { describe, expect, it } from "vitest";
import { parseCsv } from "./product-import-csv";

describe("aspa no meio de uma célula sem aspas", () => {
  it("fica como texto: polegada no nome não abre aspas nem engole o resto do arquivo", () => {
    const parsed = parseCsv('Nome;Preço\nTela 5" LED;10\nCabo;5\n');

    expect(parsed).toMatchObject({ kind: "ok", separator: ";" });
    if (parsed.kind !== "ok") {
      throw new Error("expected an ok reading");
    }
    expect(parsed.records.map((record) => record.cells)).toEqual([
      ['Tela 5" LED', "10"],
      ["Cabo", "5"],
    ]);
  });

  it("aspa no fim da célula também fica como texto, sem aspa aberta", () => {
    const parsed = parseCsv('Nome\nFita 3"\nCola\n');

    expect(parsed.kind).toBe("ok");
    if (parsed.kind !== "ok") {
      throw new Error("expected an ok reading");
    }
    expect(parsed.records.map((record) => record.cells)).toEqual([
      ['Fita 3"'],
      ["Cola"],
    ]);
  });
});
