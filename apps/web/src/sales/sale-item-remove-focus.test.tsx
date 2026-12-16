// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { writeSaleDraft } from "./sale-draft-storage";
import {
  addItem,
  createBlankSaleForm,
  selectItemProduct,
  selectItemVariant,
  updateItem,
} from "./sale-form-model";
import { saleItemSearchId } from "./sale-variant-picker";

const PRODUCT_ID = "11111111-1111-4111-8111-111111111111";
const VARIANT_ID = "22222222-2222-4222-8222-222222222222";
const SECOND_PRODUCT_ID = "33333333-3333-4333-8333-333333333333";
const SECOND_VARIANT_ID = "44444444-4444-4444-8444-444444444444";

function balance(productId: string, variantId: string, name: string) {
  return {
    isDefaultVariant: false,
    listPrice: "59.90",
    movingAverageCost: null,
    productId,
    productName: name,
    productStatus: "active",
    quantity: 9,
    sku: null,
    updatedAt: null,
    values: [],
    variantId,
    version: 1,
  };
}

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: () =>
        Promise.resolve({
          entries: [
            balance(PRODUCT_ID, VARIANT_ID, "Camiseta · Azul"),
            balance(SECOND_PRODUCT_ID, SECOND_VARIANT_ID, "Calça · Preta"),
          ],
          more: false,
        }),
    },
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
  },
}));

const { SalePage } = await import("./sale-page");

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const ORGANIZATION = {
  id: ORG,
  name: "Loja de teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
} as never;
const NOW = new Date("2026-11-03T15:00:00.000Z");
const REMOVE_FIRST = /^Remover Camiseta · Azul/;
const REMOVE_SECOND = /^Remover Calça · Preta/;
const REMOVE_EMPTY = /^Remover item 2/;
const SEARCH_ID = /^sale-item-.+-search$/;

function chosenItem(
  form: ReturnType<typeof createBlankSaleForm>,
  draftId: string,
  label: string,
  ids: readonly [string, string]
) {
  let next = selectItemProduct(form, draftId, ids[0]);
  next = selectItemVariant(next, draftId, ids[1], label);
  return updateItem(next, draftId, {
    chargedUnitPrice: "49,90",
    listedUnitPrice: "59,90",
    quantity: "1",
  });
}

function seedDraft(second: "chosen" | "empty") {
  let form = chosenItem(
    createBlankSaleForm(() => "d1"),
    "d1",
    "Camiseta · Azul",
    [PRODUCT_ID, VARIANT_ID]
  );
  form = addItem(form, "d2");
  if (second === "chosen") {
    form = chosenItem(form, "d2", "Calça · Preta", [
      SECOND_PRODUCT_ID,
      SECOND_VARIANT_ID,
    ]);
  }
  writeSaleDraft(window.sessionStorage, ORG, {
    form,
    startedAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  });
}

async function mount() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SalePage />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("radiogroup", { name: "Método de pagamento" });
}

function pressRemove(name: RegExp) {
  const trash = screen.getByRole("button", { name });
  trash.focus();
  fireEvent.click(trash);
}

function confirmRemove() {
  const confirm = screen.getByRole("button", { name: "Remover item" });
  confirm.focus();
  fireEvent.click(confirm);
  // the browser drops the focus of a control that leaves the page; happy-dom keeps it on the detached node
  (document.activeElement as HTMLElement | null)?.blur();
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

describe("remover um item da venda não perde o foco", () => {
  it("confirmar 'Remover item' com outro item escolhido leva o foco a 'Adicionar item'", async () => {
    seedDraft("chosen");
    await mount();
    pressRemove(REMOVE_SECOND);
    confirmRemove();
    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Adicionar item" })
      );
    });
  });

  it("remover o item vazio leva o foco a 'Adicionar item'", async () => {
    seedDraft("empty");
    await mount();
    const trash = screen.getByRole("button", { name: REMOVE_EMPTY });
    trash.focus();
    fireEvent.click(trash);
    (document.activeElement as HTMLElement | null)?.blur();
    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Adicionar item" })
      );
    });
  });

  it("remover o único item escolhido, sobrando um vazio, leva o foco à busca do vazio", async () => {
    seedDraft("empty");
    await mount();
    pressRemove(REMOVE_FIRST);
    confirmRemove();
    await waitFor(() => {
      expect(document.activeElement).toBe(
        document.getElementById(saleItemSearchId("d2"))
      );
    });
    expect(screen.queryByRole("button", { name: "Adicionar item" })).toBeNull();
    expect((document.activeElement as HTMLElement).id).toBe(
      "sale-item-d2-search"
    );
  });
});

describe("o foco que já ia à busca do item continua indo", () => {
  it("'Adicionar item' leva à busca da linha nova", async () => {
    seedDraft("chosen");
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Adicionar item" }));
    await waitFor(() => {
      const active = document.activeElement as HTMLElement;
      expect(active.id).toMatch(SEARCH_ID);
      expect(["d1", "d2"].map(saleItemSearchId)).not.toContain(active.id);
    });
  });

  it("'Limpar venda' leva à busca do item em branco", async () => {
    seedDraft("chosen");
    await mount();
    fireEvent.click(screen.getByRole("button", { name: "Limpar venda" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Limpar venda" })
    );
    await waitFor(() => {
      expect((document.activeElement as HTMLElement).id).toMatch(SEARCH_ID);
    });
  });
});
