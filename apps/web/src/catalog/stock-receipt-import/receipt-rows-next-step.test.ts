import { describe, expect, it, vi } from "vitest";
import { previewReceipts, type ReceiptPreview } from "./receipt-rows";
import { withCommandIds } from "./receipt-send";

vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { receiveStock: vi.fn() } },
}));

const TODAY = "2026-12-19";
const HEADER = "Nome;Quantidade;Custo de cada unidade";

function balance(productName: string, id: number) {
  const suffix = String(id).padStart(12, "0");
  return {
    isDefaultVariant: true,
    movingAverageCost: "10.00",
    productId: `0199c2d0-0000-7000-8000-${suffix}`,
    productName,
    productStatus: "active" as const,
    quantity: 5,
    values: [],
    variantId: `0199c2d0-0000-7000-9000-${suffix}`,
    version: 1,
  };
}

const balances = [
  balance("Camiseta", 1),
  balance("Caneca", 2),
  balance("Boné", 3),
  balance("Meia", 4),
  balance("Bolsa", 5),
];

function preview(...lines: string[]) {
  const bytes = new TextEncoder().encode([HEADER, ...lines, ""].join("\n"));
  const result = previewReceipts(bytes, balances, TODAY);
  if (result.kind !== "ok") {
    throw new Error(`the file was refused: ${result.problem}`);
  }
  return result;
}

type Preview = Extract<ReceiptPreview, { kind: "ok" }>;

const entering = (result: Preview) => result.ready.map((row) => row.rowNumber);

const reasons = (result: Preview) =>
  result.refused.map((row) => [
    row.rowNumber,
    row.errors.map((error) => error.message).join(" "),
  ]);

const repeatOf = (line: number) =>
  `Linha repetida: o produto é o mesmo da linha ${line}, e só aquela entra`;

describe("a repeated row names the row that enters", () => {
  it("points from line 7 to line 3", () => {
    const result = preview(
      "Caneca;1;1,00",
      "Camiseta;1;1,00",
      "Boné;1;1,00",
      "Meia;1;1,00",
      "Bolsa;1;1,00",
      "Camiseta;2;3,00"
    );

    expect(entering(result)).toEqual([2, 3, 4, 5, 6]);
    expect(reasons(result)).toEqual([[7, repeatOf(3)]]);
  });

  it("points every later row of a product to the first one, whatever the case", () => {
    const result = preview(
      "Camiseta;1;1,00",
      "camiseta ;2;1,00",
      "CAMISETA;3;1,00"
    );

    expect(entering(result)).toEqual([2]);
    expect(reasons(result)).toEqual([
      [3, repeatOf(2)],
      [4, repeatOf(2)],
    ]);
  });

  it("keeps a line number for each product", () => {
    const result = preview(
      "Camiseta;1;1,00",
      "Caneca;1;1,00",
      "Caneca;1;1,00",
      "Camiseta;1;1,00"
    );

    expect(reasons(result)).toEqual([
      [4, repeatOf(3)],
      [5, repeatOf(2)],
    ]);
  });

  it("never points to a row refused for another error", () => {
    const result = preview(
      "Camiseta;0;1,00",
      "Camiseta;2;1,00",
      "Camiseta;3;1,00"
    );

    expect(entering(result)).toEqual([3]);
    expect(reasons(result)).toEqual([
      [2, "Use um número inteiro maior que zero."],
      [4, repeatOf(3)],
    ]);
  });

  it("never points to a row with more cells than the header", () => {
    const result = preview(
      "Camiseta;1;1,00;sobrou",
      "Camiseta;2;1,00",
      "Camiseta;3;1,00"
    );

    expect(entering(result)).toEqual([3]);
    expect(reasons(result)[1]).toEqual([4, repeatOf(3)]);
  });
});

describe("what enters does not depend on the text of the refusals", () => {
  it("keeps the rows that enter and their command ids", async () => {
    const result = preview(
      "Camiseta;0;1,00",
      "Camiseta;2;12,50",
      "Fantasma;1;1,00",
      "Caneca;3;R$ 1.234,50",
      "Camiseta;4;9,00"
    );

    const rows = await withCommandIds({
      fileHash: "a".repeat(64),
      organizationId: "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0",
      rows: result.ready,
      today: TODAY,
    });

    expect(
      rows.map(({ commandId, quantity, rowNumber, unitCost }) => ({
        commandId,
        quantity,
        rowNumber,
        unitCost,
      }))
    ).toEqual([
      {
        commandId: "1931025a-085a-84d5-993e-8bdc0b00e756",
        quantity: 2,
        rowNumber: 3,
        unitCost: "12.50",
      },
      {
        commandId: "f7df71a5-ee88-85f8-a848-10f8fe2cba31",
        quantity: 3,
        rowNumber: 5,
        unitCost: "1234.50",
      },
    ]);
  });
});
