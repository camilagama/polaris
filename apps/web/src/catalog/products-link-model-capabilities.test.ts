import { describe, expect, it, vi } from "vitest";

const grants = vi.hoisted(
  (): Record<string, readonly string[]> => ({
    adjuster: ["inventory:adjust"],
    "adjuster-reader": ["catalog:read", "inventory:adjust"],
    "catalog-reader": ["catalog:read"],
    "stock-reader": ["inventory:read"],
  })
);

vi.mock(
  "@polaris/domain/authorization/capabilities",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@polaris/domain/authorization/capabilities")
    >()),
    hasCapabilityForRole: (role: string, capability: string) =>
      grants[role]?.includes(capability) ?? false,
  })
);

const {
  canReceiveBySpreadsheet,
  productStockHref,
  stockProductHref,
  stockProductLinks,
  STOCK_QUERY_MAX,
} = await import("./products-link-model");

describe("stockProductLinks segue a capacidade de cada destino", () => {
  it("quem só lê o catálogo abre o produto, não o estoque", () => {
    expect(stockProductLinks("catalog-reader")).toEqual({
      toProduct: true,
      toStock: false,
    });
  });

  it("quem só lê o estoque abre o estoque, não o produto", () => {
    expect(stockProductLinks("stock-reader")).toEqual({
      toProduct: false,
      toStock: true,
    });
  });
});

describe("canReceiveBySpreadsheet pede ler o catálogo e ajustar o estoque", () => {
  it("aceita quem tem as duas capacidades", () => {
    expect(canReceiveBySpreadsheet("adjuster-reader")).toBe(true);
  });

  it("recusa quem só lê o catálogo", () => {
    expect(canReceiveBySpreadsheet("catalog-reader")).toBe(false);
  });

  it("recusa quem só ajusta o estoque", () => {
    expect(canReceiveBySpreadsheet("adjuster")).toBe(false);
  });

  it("recusa quem só lê o estoque", () => {
    expect(canReceiveBySpreadsheet("stock-reader")).toBe(false);
  });
});

describe("productStockHref dá o link do estoque só a quem lê o estoque", () => {
  const product = { name: "Camiseta", status: "active" };

  it("dá o link a quem lê o estoque", () => {
    expect(productStockHref(product, "stock-reader")).toBe(
      "/inventory?busca=Camiseta"
    );
  });

  it("não dá o link a quem só lê o catálogo", () => {
    expect(productStockHref(product, "catalog-reader")).toBeNull();
  });
});

describe("stockProductHref corta o nome no que a busca do servidor aceita", () => {
  it("manda exatamente o máximo de caracteres de um nome maior", () => {
    const href = stockProductHref("a".repeat(STOCK_QUERY_MAX + 50), false);
    const busca = new URL(href, "https://exemplo.test").searchParams.get(
      "busca"
    );

    expect(busca).toBe("a".repeat(STOCK_QUERY_MAX));
  });
});
