import { describe, expect, it } from "vitest";
import {
  readStockEntryRequest,
  STOCK_HREF,
  variantEntryHref,
} from "./stock-entry-link";

const variantId = "0199c2d0-0000-7000-8000-000000000002";

describe("o endereço da entrada de estoque fora da venda", () => {
  it("leva a variante e nada mais", () => {
    expect(variantEntryHref(variantId)).toBe(`/inventory?entrada=${variantId}`);
  });

  it("é lido como a entrada de 1 unidade, sem a volta à venda", () => {
    const { search } = new URL(
      variantEntryHref(variantId),
      "https://polaris.test"
    );

    expect(readStockEntryRequest(search)).toEqual({ quantity: 1, variantId });
  });

  it("a tela de Estoque sozinha não pede entrada nenhuma", () => {
    const { pathname, search } = new URL(STOCK_HREF, "https://polaris.test");

    expect(pathname).toBe("/inventory");
    expect(readStockEntryRequest(search)).toBeNull();
  });
});
