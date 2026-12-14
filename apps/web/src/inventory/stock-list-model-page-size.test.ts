import { describe, expect, it } from "vitest";
import {
  defaultStockFilters,
  STOCK_PAGE_SIZE,
  stockListRequest,
} from "./stock-list-model";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";

describe("o tamanho da página do Estoque", () => {
  // DESIGN.md (Produtos, Lista longa): "50 linhas de cada vez, com "Carregar mais" (... como no Estoque)". Os outros testes usam a constante dos dois lados.
  it("pede 50 linhas de cada vez, na primeira leitura e em cada Carregar mais", () => {
    expect(STOCK_PAGE_SIZE).toBe(50);
    expect(
      stockListRequest(organizationId, defaultStockFilters, null).limit
    ).toBe(50);
    expect(
      stockListRequest(organizationId, defaultStockFilters, "next-cursor").limit
    ).toBe(50);
  });

  it("mantém as 50 linhas com busca, filtro de saldo e custo desconhecido", () => {
    expect(
      stockListRequest(
        organizationId,
        {
          includeArchived: true,
          query: "azul",
          stock: "without_stock",
          unknownCost: true,
        },
        null
      ).limit
    ).toBe(50);
  });
});
