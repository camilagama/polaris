import { describe, expect, it } from "vitest";
import { parseCsv } from "./product-import-csv";

describe("separador da planilha no empate", () => {
  it("com um ; e uma , no cabeçalho fica o ; (padrão do Excel em português)", () => {
    expect(parseCsv("Nome;Preço,X\nA;1,50\n")).toMatchObject({
      kind: "ok",
      separator: ";",
    });
  });

  it("com uma , a mais que os ; fica a ,", () => {
    expect(parseCsv("Nome,Preço;X,Y\nA,1;2\n")).toMatchObject({
      kind: "ok",
      separator: ",",
    });
  });

  it("não conta o que está entre aspas", () => {
    expect(parseCsv('"A;B;C",D\nx,y\n')).toMatchObject({ separator: "," });
    expect(parseCsv('"A,B,C";D\nx;y\n')).toMatchObject({ separator: ";" });
  });
});
