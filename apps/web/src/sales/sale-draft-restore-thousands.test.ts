import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  refreshedDraftMessage,
  refreshRestoredItems,
} from "./sale-draft-restore";
import { readSaleDraft, writeSaleDraft } from "./sale-draft-storage";
import { createBlankSaleForm, updateItem } from "./sale-form-model";

const ORGANIZATION = "org_1";
const VARIANT = "0199c2d0-0000-7000-8000-0000000000b1";
const NOW = new Date("2026-12-25T15:00:00.000Z");

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

const entry: InventoryBalanceEntryReadModel = {
  isDefaultVariant: false,
  listPrice: "1300.00",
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

describe("rascunho restaurado com 1.250,00", () => {
  it("mantém o preço cobrado digitado e a mensagem o mostra como R$ 1.250,00", () => {
    let next = 0;
    const createId = () => {
      next += 1;
      return `draft-${next}`;
    };
    let form = createBlankSaleForm(createId);
    form = updateItem(form, "draft-1", {
      chargedUnitPrice: "1.250,00",
      label: "Bolsa",
      listedUnitPrice: "1200,00",
      productId: entry.productId,
      variantId: VARIANT,
    });
    const storage = memoryStorage();
    writeSaleDraft(storage, ORGANIZATION, {
      form,
      startedAt: NOW.toISOString(),
    });
    const restored = readSaleDraft(
      storage,
      ORGANIZATION,
      NOW,
      "America/Sao_Paulo"
    );
    if (restored.kind !== "restored") {
      throw new Error(`draft not restored: ${restored.kind}`);
    }

    const refreshed = refreshRestoredItems(
      restored.draft.form,
      [VARIANT],
      [entry],
      createId,
      false
    );

    expect(refreshed.form.items[0]?.chargedUnitPrice).toBe("1.250,00");
    expect(refreshedDraftMessage(refreshed)).toContain(
      "o preço cobrado continua R$ 1.250,00."
    );
  });
});
