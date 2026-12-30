import { describe, expect, it, vi } from "vitest";
import { createReceiptRun, sendReceipts } from "./receipt-send";
import { ready, rpcError } from "./receipt-send-test-helpers";

vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { receiveStock: vi.fn() } },
}));

const ORGANIZATION = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";

async function refusalText(code: string, reason?: string) {
  const [row] = createReceiptRun(
    [{ ...ready(1), commandId: "0199c2d0-0000-7000-a000-000000000001" }],
    "2026-12-19",
    () => "import-1"
  ).rows;
  if (!row) {
    throw new Error("the run has no row");
  }
  const { results } = await sendReceipts(
    { importId: "i", organizationId: ORGANIZATION, rows: [row] },
    {
      receive: () =>
        Promise.reject(
          rpcError(code, reason === undefined ? undefined : { reason })
        ),
    }
  );
  const [only] = results;
  return only?.status === "refused" ? only.message : undefined;
}

const GONE = "Esta variante não existe mais nesta loja.";

/** A entrada por planilha é de Produtos: a linha que o servidor recusa segue chamada de "variante". */
describe("a recusa de uma linha da entrada por planilha", () => {
  it.each([
    [
      "CONFLICT",
      "inventory_quantity_limit",
      "A quantidade ultrapassa o limite de 2.147.483.647 unidades por variante. Reduza a quantidade.",
    ],
    [
      "CONFLICT",
      "product_deleted",
      "O produto desta variante foi removido; o estoque não pode mais ser alterado.",
    ],
    ["NOT_FOUND", "inventory_variant_not_found", GONE],
    ["NOT_FOUND", "product_variant_not_found", GONE],
    ["NOT_FOUND", "product_not_found", GONE],
    ["NOT_FOUND", undefined, GONE],
  ])("%s %s", async (code, reason, message) => {
    await expect(refusalText(code, reason)).resolves.toBe(message);
  });
});
