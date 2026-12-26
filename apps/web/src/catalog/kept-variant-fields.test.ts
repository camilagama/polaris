import { describe, expect, it } from "vitest";
import {
  type KeptVariants,
  keptWithConfiguration,
  keptWithFields,
  keptWithoutField,
} from "./kept-variant-fields";
import { emptyConfigurationDraft } from "./product-variants-model";

const typed = { v1: { base: "", text: "49,90" } };
const kept: KeptVariants = {
  configuration: null,
  fields: { price: typed },
  productId: "p1",
};

describe("o que a página guarda das variantes", () => {
  it("guarda o campo digitado e não desenha de novo quando nada muda", () => {
    expect(keptWithFields(null, "p1", "price", typed)).toEqual(kept);
    expect(keptWithFields(kept, "p1", "price", { ...typed })).toBe(kept);
    expect(keptWithFields(null, "p1", "sku", {})).toBeNull();
    expect(keptWithFields(kept, "p2", "sku", {})).toBe(kept);
  });

  it("a configuração e os campos saem um sem levar o outro", () => {
    const both = keptWithConfiguration(kept, "p1", emptyConfigurationDraft);
    expect(both).toEqual({ ...kept, configuration: emptyConfigurationDraft });
    expect(keptWithFields(both, "p1", "price", {})).toEqual({
      configuration: emptyConfigurationDraft,
      fields: {},
      productId: "p1",
    });
    expect(keptWithConfiguration(both, "p1", null)).toEqual(kept);
    expect(keptWithConfiguration(kept, "p2", null)).toBe(kept);
  });

  it("o valor enviado sai; o de outro produto fica", () => {
    expect(keptWithoutField(kept, "p1", "price", "v1", "49,90")).toBeNull();
    expect(keptWithoutField(kept, "p2", "price", "v1", "49,90")).toBe(kept);
    expect(keptWithoutField(kept, "p1", "sku", "v1", "49,90")).toBe(kept);
    expect(keptWithoutField(null, "p1", "price", "v1", "49,90")).toBeNull();
  });

  it("o texto digitado por cima enquanto a resposta vinha fica", () => {
    expect(keptWithoutField(kept, "p1", "price", "v1", "39,90")).toBe(kept);
  });
});
