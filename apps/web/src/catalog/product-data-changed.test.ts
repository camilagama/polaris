import type { ProductReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  emptyDraft,
  isProductDraftChanged,
  productDraftOf,
} from "./product-form";

const saved = productDraftOf({
  categoryId: "c1",
  description: "Algodão",
  name: "Jaqueta",
} as ProductReadModel);

describe("há mudança nos Dados", () => {
  it("não há quando tudo é igual ao salvo", () => {
    expect(isProductDraftChanged({ ...saved }, saved)).toBe(false);
  });

  it("espaço nas pontas do nome ou da descrição não conta", () => {
    const typed = {
      ...saved,
      description: "\n Algodão  ",
      name: "  Jaqueta ",
    };
    expect(isProductDraftChanged(typed, saved)).toBe(false);
  });

  it.each([
    ["o nome", { name: "Casaco" }],
    ["um espaço no meio do nome", { name: "Jaque ta" }],
    ["a descrição", { description: "Lã" }],
    ["a descrição apagada", { description: "" }],
    ["a categoria", { categoryId: "c2" }],
    ["a categoria tirada", { categoryId: "" }],
  ])("há quando muda %s", (_what, change) => {
    expect(isProductDraftChanged({ ...saved, ...change }, saved)).toBe(true);
  });

  it("produto salvo sem descrição nem categoria: o formulário vazio nesses campos não é mudança", () => {
    const bare = productDraftOf({
      categoryId: null,
      description: null,
      name: "Boné",
    } as ProductReadModel);
    expect(isProductDraftChanged({ ...bare, description: "  " }, bare)).toBe(
      false
    );
  });

  it("no produto novo, o preço digitado conta", () => {
    expect(
      isProductDraftChanged({ ...emptyDraft, listPrice: "10" }, emptyDraft)
    ).toBe(true);
  });
});
