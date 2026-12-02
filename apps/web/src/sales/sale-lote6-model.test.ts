import { describe, expect, it } from "vitest";
import {
  createBlankSaleForm,
  evaluateSaleForm,
  NO_PROFILE_CHOICE,
  selectPaymentMethod,
  selectProfileChoice,
  stockView,
  updateItem,
} from "./sale-form-model";

const NOW = new Date("2026-12-01T15:00:00.000Z");

describe("a venda vazia ainda não tem erro em campo nenhum", () => {
  it("com Pix marcado e nada tocado, o perfil de pagamento não vem inválido", () => {
    let form = createBlankSaleForm(() => "d1");
    form = selectPaymentMethod(form, "pix");
    const { errors } = evaluateSaleForm(
      form,
      { profiles: [], stock: {} },
      { now: NOW, showRequired: false }
    );
    expect(errors).toEqual({});
  });

  it("só depois do envio o campo vazio ganha a frase de erro", () => {
    const form = createBlankSaleForm(() => "d1");
    const { errors } = evaluateSaleForm(
      form,
      { profiles: [], stock: {} },
      { now: NOW, showRequired: true }
    );
    expect(Object.values(errors).every((message) => message !== "")).toBe(true);
    expect(Object.keys(errors).length).toBeGreaterThan(0);
  });
});

describe("a prévia de taxas sem perfil", () => {
  it("marca o perfil escolhido como 'Sem perfil' e só aí", () => {
    let form = createBlankSaleForm(() => "d1");
    form = updateItem(form, "d1", {
      chargedUnitPrice: "10,00",
      label: "Camiseta · Preta",
      listedUnitPrice: "10,00",
      productId: "11111111-1111-4111-8111-111111111111",
      quantity: "1",
      variantId: "22222222-2222-4222-8222-222222222222",
    });
    form = selectPaymentMethod(form, "pix");
    form = selectProfileChoice(form, NO_PROFILE_CHOICE, []);
    const evaluation = evaluateSaleForm(
      form,
      { profiles: [], stock: {} },
      { now: NOW, showRequired: true }
    );
    expect(evaluation.feePreview?.withoutProfile).toBe(true);
  });
});

describe("o custo desconhecido da linha do item", () => {
  it("diz 'Sem custo cadastrado', numa linha e sem jargão", () => {
    const view = stockView(
      {
        status: "ready",
        value: {
          movingAverageCost: null,
          quantity: 3,
          variantId: "22222222-2222-4222-8222-222222222222",
          version: 1,
        },
      },
      true
    );
    expect(view?.costText).toBe("Sem custo cadastrado");
    expect(view?.costText).not.toContain("indeterminada");
  });
});
