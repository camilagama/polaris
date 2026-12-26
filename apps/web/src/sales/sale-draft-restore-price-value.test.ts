import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  refreshedDraftMessage,
  refreshRestoredItems,
} from "./sale-draft-restore";
import {
  createBlankSaleForm,
  type ItemDraft,
  updateItem,
} from "./sale-form-model";

const VARIANT = "0199c2d0-0000-7000-8000-0000000000b1";

function entry(listPrice: string): InventoryBalanceEntryReadModel {
  return {
    isDefaultVariant: false,
    listPrice,
    movingAverageCost: null,
    productId: "0199c2d0-0000-7000-8000-0000000000f1",
    productName: "Bolsa",
    productStatus: "active",
    quantity: 5,
    sku: null,
    updatedAt: null,
    values: [{ optionName: "color", optionValueName: "Azul" }],
    variantId: VARIANT,
    version: 1,
  };
}

function restore(
  prices: Pick<ItemDraft, "chargedUnitPrice" | "listedUnitPrice">,
  listPrice: string,
  outcomeUnknown = false
) {
  const form = updateItem(
    createBlankSaleForm(() => "draft-1"),
    "draft-1",
    {
      label: "Bolsa",
      productId: entry(listPrice).productId,
      variantId: VARIANT,
      ...prices,
    }
  );
  const refreshed = refreshRestoredItems(
    form,
    [VARIANT],
    [entry(listPrice)],
    () => "spare",
    outcomeUnknown
  );
  const [item] = refreshed.form.items;
  return { form, item, refreshed };
}

describe("o preço de tabela do rascunho restaurado é comparado pelo valor", () => {
  it.each(["1250", "1250,00", "1.250,00", "1250.00", " 1250,0 ", "01250,00"])(
    "tabela escrita como %j não muda: sem aviso e sem reescrever o campo",
    (written) => {
      const { item, refreshed } = restore(
        { chargedUnitPrice: written, listedUnitPrice: written },
        "1250.00"
      );

      expect(item).toMatchObject({
        chargedUnitPrice: written,
        listedUnitPrice: written,
      });
      expect(refreshed.repriced).toEqual([]);
      expect(refreshedDraftMessage(refreshed)).toBeNull();
    }
  );

  it("com a tabela no mesmo valor, o preço negociado fica como foi escrito", () => {
    const { item, refreshed } = restore(
      { chargedUnitPrice: "1.100,00", listedUnitPrice: "1.250,00" },
      "1250.00"
    );

    expect(item).toMatchObject({
      chargedUnitPrice: "1.100,00",
      listedUnitPrice: "1.250,00",
    });
    expect(refreshedDraftMessage(refreshed)).toBeNull();
  });

  it.each([
    ["1.250,00", "1250,00"],
    ["1250", "1.250,00"],
    ["1250.00", "1250,00"],
  ])(
    "cobrado %j igual à tabela %j em valor acompanha a tabela nova",
    (charged, listed) => {
      const { item, refreshed } = restore(
        { chargedUnitPrice: charged, listedUnitPrice: listed },
        "1300.00"
      );

      expect(item).toMatchObject({
        chargedUnitPrice: "1300,00",
        listedUnitPrice: "1300,00",
      });
      expect(refreshedDraftMessage(refreshed)).toBe(
        "Bolsa · Azul: preço de tabela atualizado para R$ 1.300,00; o preço cobrado acompanhou."
      );
    }
  );

  it("o cobrado de valor diferente continua sendo da pessoa", () => {
    const { item, refreshed } = restore(
      { chargedUnitPrice: "1.250,01", listedUnitPrice: "1250,00" },
      "1300.00"
    );

    expect(item).toMatchObject({
      chargedUnitPrice: "1.250,01",
      listedUnitPrice: "1300,00",
    });
    expect(refreshedDraftMessage(refreshed)).toBe(
      "Bolsa · Azul: preço de tabela atualizado para R$ 1.300,00; o preço cobrado continua R$ 1.250,01."
    );
  });

  it("tabela vazia continua recebendo o preço, e o cobrado vazio vai junto", () => {
    const { item } = restore(
      { chargedUnitPrice: "", listedUnitPrice: "" },
      "1250.00"
    );

    expect(item).toMatchObject({
      chargedUnitPrice: "1250,00",
      listedUnitPrice: "1250,00",
    });
  });

  it("um texto pela metade é comparado como texto", () => {
    const { item } = restore(
      { chargedUnitPrice: "1250,", listedUnitPrice: "1250," },
      "1250.00"
    );

    expect(item).toMatchObject({
      chargedUnitPrice: "1250,00",
      listedUnitPrice: "1250,00",
    });
  });

  it("cobrado ilegível não passa por igual a uma tabela legível", () => {
    const { item } = restore(
      { chargedUnitPrice: "1250,", listedUnitPrice: "1250,00" },
      "1300.00"
    );

    expect(item).toMatchObject({
      chargedUnitPrice: "1250,",
      listedUnitPrice: "1300,00",
    });
  });

  it("com a tentativa sem resposta, o carrinho fica intocado", () => {
    const { form, refreshed } = restore(
      { chargedUnitPrice: "1.250,00", listedUnitPrice: "1250,00" },
      "1300.00",
      true
    );

    expect(refreshed.form).toBe(form);
    expect(refreshedDraftMessage(refreshed)).toBeNull();
  });
});
