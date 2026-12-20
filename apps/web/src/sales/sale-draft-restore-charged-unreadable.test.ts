import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  draftVariantIds,
  refreshedDraftMessage,
  refreshRestoredItems,
} from "./sale-draft-restore";
import {
  addItem,
  createBlankSaleForm,
  type ItemDraft,
  NO_PROFILE_CHOICE,
  type SaleFormState,
  selectPaymentMethod,
  selectProfileChoice,
  updateItem,
} from "./sale-form-model";

const SHIRT = "0199c2d0-0000-7000-8000-0000000000b1";
const CAP = "0199c2d0-0000-7000-8000-0000000000b2";
const MUG = "0199c2d0-0000-7000-8000-0000000000b3";

function entry(
  variantId: string,
  changes: Partial<InventoryBalanceEntryReadModel> = {}
): InventoryBalanceEntryReadModel {
  return {
    isDefaultVariant: false,
    listPrice: "50.00",
    movingAverageCost: null,
    productId: "0199c2d0-0000-7000-8000-0000000000f1",
    productName: "Camiseta",
    productStatus: "active",
    quantity: 5,
    sku: null,
    updatedAt: null,
    values: [{ optionName: "color", optionValueName: "Azul" }],
    variantId,
    version: 1,
    ...changes,
  };
}

function ids() {
  let next = 0;
  return () => {
    next += 1;
    return `draft-${next}`;
  };
}

function line(variantId: string, prices: Partial<ItemDraft> = {}) {
  return {
    chargedUnitPrice: "50,00",
    label: "Antigo",
    listedUnitPrice: "50,00",
    productId: "0199c2d0-0000-7000-8000-0000000000f1",
    quantity: "1",
    variantId,
    ...prices,
  };
}

/** Three lines as the cart was left; the cap's charged price was erased before the tab closed. */
function cartOfThreeWithCapPriceErased(): SaleFormState {
  const createId = ids();
  let form = createBlankSaleForm(createId);
  form = addItem(form, createId());
  form = addItem(form, createId());
  form = updateItem(form, "draft-1", line(SHIRT, { label: "Camiseta" }));
  form = updateItem(
    form,
    "draft-2",
    line(CAP, { chargedUnitPrice: "", label: "Boné" })
  );
  form = updateItem(form, "draft-3", line(MUG, { label: "Caneca" }));
  form = selectPaymentMethod(form, "pix");
  return selectProfileChoice(form, NO_PROFILE_CHOICE, []);
}

describe("a cart that came back from the tab with a charged price left empty", () => {
  function restoreWithNewCapListPrice() {
    const form = cartOfThreeWithCapPriceErased();
    return refreshRestoredItems(
      form,
      draftVariantIds(form),
      [
        entry(SHIRT),
        entry(CAP, { listPrice: "60.00", productName: "Boné" }),
        entry(MUG),
      ],
      ids(),
      false
    );
  }

  it("keeps the empty charged price while the list price is taken", () => {
    const [, cap] = restoreWithNewCapListPrice().form.items;

    expect(cap).toMatchObject({
      chargedUnitPrice: "",
      label: "Boné · Azul",
      listedUnitPrice: "60,00",
    });
  });

  it("says the charged price did not change, not that it followed the list", () => {
    expect(refreshedDraftMessage(restoreWithNewCapListPrice())).toBe(
      "Boné · Azul: preço de tabela atualizado para R$ 60,00; o preço cobrado não mudou."
    );
  });
});
