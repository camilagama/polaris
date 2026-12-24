import type {
  LocalProductReadModel,
  LocalVariantReadModel,
  ProductListVariantReadModel,
} from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { listLocalProducts } from "./local-products";
import { filterProducts } from "./product-search-model";

const variant = (
  sku: string | null,
  ...values: string[]
): ProductListVariantReadModel => ({ listPrice: null, sku, values });

const products = [
  {
    id: "camiseta",
    name: "Camiseta",
    variants: [
      variant("CAM-AZ-P", "Azul", "P"),
      variant("CAM-VM-G", "Vermelha", "G"),
    ],
  },
  { id: "calca", name: "Calça jeans", variants: [variant(null)] },
  { id: "caneca", name: "Caneca", variants: [variant("7891234", "Café")] },
];

const found = (query: string) =>
  filterProducts(products, query).map((product) => product.id);

describe("busca de Produtos por nome, variante e SKU", () => {
  it.each([
    ["o SKU inteiro", "CAM-AZ-P", ["camiseta"]],
    ["o SKU em minúsculas", "cam-vm-g", ["camiseta"]],
    ["o começo do SKU", "cam-az", ["camiseta"]],
    ["o meio do SKU", "9123", ["caneca"]],
    ["o nome e a cor", "camiseta azul", ["camiseta"]],
    ["a cor antes do nome", "azul camiseta", ["camiseta"]],
    ["o nome e o SKU", "caneca 789", ["caneca"]],
    ["o valor da variante sem acento", "cafe", ["caneca"]],
    ["o nome sem acento", "calca", ["calca"]],
    ["as palavras do nome fora de ordem", "jeans calca", ["calca"]],
    ["espaços repetidos e nas pontas", "  camiseta    azul  ", ["camiseta"]],
  ])("acha por %s", (_label, query, ids) => {
    expect(found(query)).toEqual(ids);
  });

  it("não junta palavras de duas variantes do mesmo produto", () => {
    expect(found("azul g")).toEqual([]);
    expect(found("vermelha cam-az")).toEqual([]);
  });

  it("uma palavra não junta o nome, o valor e o SKU", () => {
    expect(found("camisetaazul")).toEqual([]);
    expect(found("pcam")).toEqual([]);
  });

  it("toda palavra precisa aparecer", () => {
    expect(found("camiseta verde")).toEqual([]);
  });

  it("devolve cada produto uma vez, mesmo com várias variantes que batem", () => {
    expect(found("cam-")).toEqual(["camiseta"]);
    expect(found("ca")).toEqual(["camiseta", "calca", "caneca"]);
  });

  it("texto vazio ou só de espaços mantém todos, na ordem, em outra lista", () => {
    const all = filterProducts(products, "   ");
    expect(all).toEqual(products);
    expect(all).not.toBe(products);
  });
});

describe("leitura antiga, sem as variantes", () => {
  const old = [
    { id: "calca", name: "Calça jeans" },
    { id: "bone", name: "Boné aba reta" },
  ];
  const ids = (query: string) =>
    filterProducts(old, query).map((product) => product.id);

  it("busca o nome como hoje: o texto inteiro, sem acento, em qualquer parte", () => {
    expect(ids("CALCA")).toEqual(["calca"]);
    expect(ids("ba re")).toEqual(["bone"]);
    expect(ids("jeans calca")).toEqual([]);
    expect(ids("calca  jeans")).toEqual([]);
  });

  it("uma lista de variantes vazia também não foi lida", () => {
    const none = [{ name: "Calça jeans", variants: [] }];
    expect(filterProducts(none, "calca")).toEqual(none);
    expect(filterProducts(none, "jeans calca")).toEqual([]);
  });
});

describe("busca sobre a cópia do aparelho", () => {
  const row: LocalProductReadModel = {
    archivedAt: null,
    categoryId: null,
    deletedAt: null,
    description: null,
    id: "p1",
    name: "Camiseta",
    updatedAt: "2026-10-14T12:00:00.000Z",
    version: 1,
  };
  const variantRow: LocalVariantReadModel = {
    id: "v1",
    isDefault: false,
    listPrice: null,
    position: 0,
    productId: "p1",
    sku: "CAM-AZ-P",
    values: [{ optionName: "Cor", optionValueName: "Azul" }],
  };

  it("acha pelo SKU e pelo nome com a cor", () => {
    const local = listLocalProducts([row], "org_1", "active", [variantRow]);
    expect(local).toHaveLength(1);
    expect(filterProducts(local, "az-p")).toEqual(local);
    expect(filterProducts(local, "camiseta azul")).toEqual(local);
  });
});
