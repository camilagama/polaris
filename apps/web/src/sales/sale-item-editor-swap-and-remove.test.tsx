// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KEPT_PRICE_NOTICE } from "./last-prices-model";
import { type ItemDraft, MONEY_TEXT_MAX_LENGTH } from "./sale-form-model";
import { ItemEditor } from "./sale-item-editor";

const mocks = vi.hoisted(() => ({ listBalances: vi.fn() }));

vi.mock("../lib/orpc", () => ({
  orpcClient: { inventory: { listBalances: mocks.listBalances } },
}));

const PRODUCT_ID = "11111111-1111-4111-8111-111111111111";
const BLUE = "22222222-2222-4222-8222-222222222222";
const RED = "33333333-3333-4333-8333-333333333333";
const PICKER = /Produto ou variante/;
const BLUE_OPTION = /Azul/;
const RED_OPTION = /Vermelha/;
const SWAP = /Trocar variante de/;
const COST = /Custo médio/;
const ENTRY_TEXT = "Dar entrada no estoque";
const ENTRY_LINK = /Dar entrada no estoque/;
const CONFIRM_BOX = "Confirmar remoção de Camiseta · Azul";
const REMOVE = "Remover Camiseta · Azul";

function entry(variantId: string, color: string) {
  return {
    isDefaultVariant: false,
    listPrice: "59.90",
    movingAverageCost: null,
    productId: PRODUCT_ID,
    productName: "Camiseta",
    productStatus: "active" as const,
    quantity: 9,
    sku: null,
    updatedAt: null,
    values: [{ optionName: "color", optionValueName: color }],
    variantId,
    version: 1,
  };
}

const noop = () => undefined;

const answer = () =>
  Promise.resolve({
    entries: [entry(BLUE, "Azul"), entry(RED, "Vermelha")],
    more: false,
  });

const ITEM: ItemDraft = {
  chargedUnitPrice: "49,90",
  draftId: "d1",
  label: "Camiseta · Azul",
  listedUnitPrice: "59,90",
  productId: PRODUCT_ID,
  quantity: "1",
  variantId: BLUE,
};

function stockOf(quantity: number) {
  return {
    [BLUE]: {
      status: "ready" as const,
      value: {
        movingAverageCost: "12.000000",
        quantity,
        variantId: BLUE,
        version: 1,
      },
    },
  };
}

function renderItem(
  overrides: Partial<ComponentProps<typeof ItemEditor>> = {}
) {
  mocks.listBalances.mockImplementation(answer);
  const onPick = vi.fn();
  render(
    <ItemEditor
      canAdjustStock
      canRemove
      errors={{}}
      index={0}
      item={ITEM}
      localSearch={undefined}
      onChange={noop}
      onPick={onPick}
      onRemove={noop}
      organizationId="org"
      priceHint={null}
      stock={stockOf(6)}
      stockWarning={undefined}
      summaryLine={undefined}
      {...overrides}
    />
  );
  return { onPick, person: userEvent.setup() };
}

const nextFrame = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => resolve());
      })
  );

const swapButton = () => screen.getByRole("button", { name: SWAP });
const removeButton = () => screen.getByRole("button", { name: REMOVE });
const charged = () =>
  screen.getByLabelText<HTMLInputElement>("Preço cobrado (un.)");

function describedText(element: HTMLElement): string {
  return (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
}

afterEach(cleanup);

describe("o item escolhido: Trocar", () => {
  it("abre a busca já com o foco e com a variante atual marcada", async () => {
    const { person } = renderItem();

    await person.click(swapButton());

    const current = await screen.findByRole("option", { name: BLUE_OPTION });
    expect(current.getAttribute("aria-selected")).toBe("true");
    expect(
      screen
        .getByRole("option", { name: RED_OPTION })
        .getAttribute("aria-selected")
    ).toBe("false");
    expect(document.activeElement).toBe(
      screen.getByLabelText("Produto ou variante")
    );
  });

  it("escolher outra variante entrega a escolha e fecha a busca", async () => {
    const { onPick, person } = renderItem();
    await person.click(swapButton());

    await person.click(await screen.findByRole("option", { name: RED_OPTION }));

    expect(onPick).toHaveBeenCalledWith(
      "d1",
      expect.objectContaining({ variantId: RED })
    );
    expect(screen.queryByRole("combobox", { name: PICKER })).toBeNull();
    expect(swapButton()).toBeTruthy();
  });

  it("sair sem escolher volta à linha e devolve o foco a Trocar", async () => {
    const { person } = renderItem();
    await person.click(swapButton());
    await screen.findByRole("option", { name: BLUE_OPTION });

    await person.keyboard("{Escape}");
    await nextFrame();

    expect(screen.queryByRole("combobox", { name: PICKER })).toBeNull();
    expect(document.activeElement).toBe(swapButton());
  });

  it("com o saldo zerado, o atalho de entrada some enquanto a busca está aberta", async () => {
    const { person } = renderItem({ stock: stockOf(0) });
    expect(screen.getByRole("link", { name: ENTRY_LINK })).toBeTruthy();

    await person.click(swapButton());
    await screen.findByRole("option", { name: BLUE_OPTION });

    // by text: the open suggestions mark the link aria-hidden, which empties its accessible name
    expect(screen.queryByText(ENTRY_TEXT)).toBeNull();
  });
});

describe("o item escolhido: remover", () => {
  it("manter o item devolve o foco ao botão de remover", async () => {
    const { person } = renderItem();
    await person.click(removeButton());

    await person.click(screen.getByRole("button", { name: "Manter item" }));
    await nextFrame();
    await nextFrame();

    await waitFor(() => expect(document.activeElement).toBe(removeButton()));
  });

  it("tocar em Trocar fecha a confirmação de remover", async () => {
    const { person } = renderItem();
    await person.click(removeButton());
    expect(screen.getByRole("group", { name: CONFIRM_BOX })).toBeTruthy();

    await person.click(swapButton());

    // by text: the open suggestions mark the box aria-hidden, which empties its accessible name
    expect(screen.queryByText("Manter item")).toBeNull();
  });
});

describe("o item escolhido: o que a linha mostra", () => {
  it("sem conexão, o custo do aparelho não aparece", () => {
    renderItem({
      localSearch: () => Promise.resolve({ entries: [], more: false }),
    });

    expect(screen.queryByText(COST)).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Saldo 6");
  });

  it("o aviso de preço mantido descreve o campo do preço cobrado", () => {
    renderItem({ priceHint: KEPT_PRICE_NOTICE });

    expect(describedText(charged())).toContain(KEPT_PRICE_NOTICE);
  });

  it("uma sugestão de preço comum não vira descrição do campo", () => {
    renderItem({ priceHint: "Preço da última venda." });

    expect(screen.getByText("Preço da última venda.")).toBeTruthy();
    expect(describedText(charged())).not.toContain("Preço da última venda.");
  });

  it("o erro da quantidade aparece no campo Quantidade", () => {
    renderItem({ errors: { "item:d1:quantity": "Informe a quantidade." } });
    const quantity = screen.getByLabelText("Quantidade");

    expect(quantity.getAttribute("aria-invalid")).toBe("true");
    expect(describedText(quantity)).toContain("Informe a quantidade.");
    expect(charged().getAttribute("aria-invalid")).not.toBe("true");
  });

  it("o preço cobrado não aceita texto além do limite de um valor", async () => {
    const { person } = renderItem({
      item: { ...ITEM, chargedUnitPrice: "" },
    });
    const onScreen = charged();

    await person.type(onScreen, "9".repeat(MONEY_TEXT_MAX_LENGTH + 5));

    expect(onScreen.maxLength).toBe(MONEY_TEXT_MAX_LENGTH);
  });
});
