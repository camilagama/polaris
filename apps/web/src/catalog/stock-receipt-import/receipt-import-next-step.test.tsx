// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReceiptImportBody } from "./receipt-import-body";
import { previewReceipts } from "./receipt-rows";
import type {
  ReceiptImportActions,
  ReceiptImportState,
} from "./use-receipt-import";

const TODAY = "2026-12-19";

function balance(
  productName: string,
  id: number,
  productStatus: "active" | "archived" = "active"
) {
  const suffix = String(id).padStart(12, "0");
  return {
    isDefaultVariant: true,
    movingAverageCost: "10.00",
    productId: `0199c2d0-0000-7000-8000-${suffix}`,
    productName,
    productStatus,
    quantity: 5,
    values: [],
    variantId: `0199c2d0-0000-7000-9000-${suffix}`,
    version: 1,
  };
}

const balances = [
  balance("Camiseta", 1),
  balance("Dupla", 2),
  balance("Dupla", 3),
  balance("Velho", 4, "archived"),
];

function renderPreview(...lines: string[]) {
  const file = ["Nome;Quantidade;Custo de cada unidade", ...lines, ""];
  const result = previewReceipts(
    new TextEncoder().encode(file.join("\n")),
    balances,
    TODAY
  );
  if (result.kind !== "ok") {
    throw new Error(`the file was refused: ${result.problem}`);
  }
  const state: ReceiptImportState = {
    file: null,
    fileProblem: null,
    pace: null,
    plan: {
      ignoredHeaders: result.ignoredHeaders,
      ready: [],
      refused: result.refused,
      today: TODAY,
      total: lines.length,
    },
    reading: false,
    run: null,
    step: { kind: "preview" },
  };
  render(
    <ReceiptImportBody
      actions={{ back: vi.fn() } as unknown as ReceiptImportActions}
      bodyRef={null}
      offline={null}
      onClose={vi.fn()}
      online
      onStop={vi.fn()}
      state={state}
      stopping={false}
      timeZone="America/Sao_Paulo"
    />
  );
}

afterEach(cleanup);

describe("a refused row of the preview says what to do", () => {
  it.each([
    [
      "a name that does not exist",
      ["Fantasma;1;1,00"],
      "Produto não encontrado: confira o nome. Se for novo, cadastre em Produtos já com o estoque",
    ],
    [
      "a name of two products",
      ["Dupla;1;1,00"],
      "Tem mais de um produto com este nome: dê a entrada pelo Estoque",
    ],
    [
      "an archived product",
      ["Velho;1;1,00"],
      "Produto arquivado: restaure em Produtos",
    ],
    [
      "a repeated row",
      ["Camiseta;1;1,00", "Camiseta;2;1,00"],
      "Linha repetida: o produto é o mesmo da linha 2, e só aquela entra",
    ],
  ])("says it for %s", (_, lines, text) => {
    renderPreview(...lines);

    expect(screen.getByText(text)).toBeTruthy();
  });
});
