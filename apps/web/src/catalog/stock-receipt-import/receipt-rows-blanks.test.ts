import { describe, expect, it } from "vitest";
import { previewReceipts } from "./receipt-rows";

const TODAY = "2026-12-19";
const HEADER = "Nome;Quantidade;Custo de cada unidade";

const camiseta = {
  isDefaultVariant: true,
  movingAverageCost: "10.00",
  productId: "0199c2d0-0000-7000-8000-000000000001",
  productName: "Camiseta",
  productStatus: "active" as const,
  quantity: 5,
  values: [],
  variantId: "0199c2d0-0000-7000-9000-000000000001",
  version: 1,
};

function preview(text: string) {
  const result = previewReceipts(
    new TextEncoder().encode(text),
    [camiseta],
    TODAY
  );
  if (result.kind !== "ok") {
    throw new Error(`expected a preview, got ${result.problem}`);
  }
  return result;
}

describe("o que o arquivo traz em branco na entrada de estoque pela planilha", () => {
  it("avisa das colunas ignoradas pelo texto sem os espaços das pontas e não conta o cabeçalho em branco", () => {
    const result = preview(`${HEADER};  Observação  ;   \nCamiseta;2;10;;\n`);

    expect(result.ignoredHeaders).toEqual(["Observação"]);
    expect(result.ready).toHaveLength(1);
    expect(result.refused).toEqual([]);
  });

  it("não recusa a linha por uma célula depois da última coluna que só tem espaços", () => {
    const result = preview(`${HEADER}\nCamiseta;2;10;   \n`);

    expect(result.refused).toEqual([]);
    expect(result.ready.map((row) => row.productName)).toEqual(["Camiseta"]);
  });

  it("recusa a linha quando a célula depois da última coluna tem texto, mesmo com espaços em volta", () => {
    const result = preview(`${HEADER}\nCamiseta;2;10;  sobrou  \n`);

    expect(result.ready).toEqual([]);
    expect(result.refused).toHaveLength(1);
    expect(result.refused[0]?.errors.map((error) => error.column)).toEqual([
      null,
    ]);
  });
});
