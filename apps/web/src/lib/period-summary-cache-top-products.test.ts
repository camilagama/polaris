import { describe, expect, it } from "vitest";
import { TOP_PRODUCTS } from "./period-summary-cache";

describe("quantos produtos o ranking Mais vendidos pede", () => {
  // DESIGN.md (Mais vendidos): "até cinco produtos do período escolhido". O Início e o Resultado pedem este número na
  // mesma chave de cópia, então ele é um só; os outros testes escrevem `TOP_PRODUCTS` dos dois lados.
  it("são cinco, o que o Início e o Resultado pedem ao servidor", () => {
    expect(TOP_PRODUCTS).toBe(5);
  });
});
