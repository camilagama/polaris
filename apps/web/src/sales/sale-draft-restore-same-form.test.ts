import { describe, expect, it } from "vitest";
import {
  refreshedDraftMessage,
  refreshRestoredItems,
} from "./sale-draft-restore";
import {
  createBlankSaleForm,
  selectItemProduct,
  selectItemVariant,
  updateItem,
} from "./sale-form-model";

const PRODUCT_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_PRODUCT_ID = "33333333-3333-4333-8333-333333333333";
const VARIANT_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_VARIANT_ID = "44444444-4444-4444-8444-444444444444";

function cart() {
  let form = createBlankSaleForm(() => "d1");
  form = selectItemProduct(form, "d1", PRODUCT_ID);
  form = selectItemVariant(form, "d1", VARIANT_ID, "Camiseta");
  return updateItem(form, "d1", {
    chargedUnitPrice: "59,90",
    listedUnitPrice: "59,90",
    quantity: "1",
  });
}

function entry(productId: string, productName: string, variantId: string) {
  return {
    isDefaultVariant: true,
    listPrice: "59.90",
    movingAverageCost: null,
    productId,
    productName,
    productStatus: "active" as const,
    quantity: 9,
    sku: null,
    updatedAt: null,
    values: [],
    variantId,
    version: 1,
  };
}

function refresh(productId: string, productName: string) {
  const form = cart();
  const refreshed = refreshRestoredItems(
    form,
    [VARIANT_ID],
    [entry(productId, productName, VARIANT_ID)],
    () => "spare",
    false
  );
  return { form, refreshed };
}

describe("refreshRestoredItems: o objeto do formulário", () => {
  it("sem diferença, devolve o mesmo formulário", () => {
    const { form, refreshed } = refresh(PRODUCT_ID, "Camiseta");

    expect(refreshed.form).toBe(form);
  });

  it.each([
    ["o nome", PRODUCT_ID, "Camisa polo"],
    ["o produto", OTHER_PRODUCT_ID, "Camiseta"],
  ])("só %s diferente: formulário novo, sem aviso", (_, productId, name) => {
    const { form, refreshed } = refresh(productId, name);

    expect(refreshed.form).not.toBe(form);
    expect(refreshed.form.items[0]).toMatchObject({ label: name, productId });
    expect(refreshedDraftMessage(refreshed)).toBeNull();
  });

  it("num carrinho com uma linha igual e outra renomeada, as duas saem certas", () => {
    const [first] = cart().items;
    const form = {
      ...cart(),
      items: [
        first,
        { ...first, draftId: "d2", label: "Boné", variantId: OTHER_VARIANT_ID },
      ],
    } as ReturnType<typeof cart>;

    const refreshed = refreshRestoredItems(
      form,
      [VARIANT_ID, OTHER_VARIANT_ID],
      [
        entry(PRODUCT_ID, "Camiseta", VARIANT_ID),
        entry(PRODUCT_ID, "Boné aba reta", OTHER_VARIANT_ID),
      ],
      () => "spare",
      false
    );

    expect(refreshed.form.items[0]).toBe(form.items[0]);
    expect(refreshed.form.items.map((item) => item.label)).toEqual([
      "Camiseta",
      "Boné aba reta",
    ]);
  });
});
