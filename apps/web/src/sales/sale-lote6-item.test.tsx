// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ItemDraft } from "./sale-form-model";

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: () => new Promise(() => undefined) },
  },
}));

const { ItemEditor } = await import("./sale-item-editor");

const variantId = "22222222-2222-4222-8222-222222222222";
const item: ItemDraft = {
  chargedUnitPrice: "10,00",
  draftId: "d1",
  label: "Camiseta · Preta",
  listedUnitPrice: "20,00",
  productId: "11111111-1111-4111-8111-111111111111",
  quantity: "2",
  variantId,
};
const noop = () => undefined;
const REMOVE_BUTTON = /^Remover Camiseta/;
const CONFIRM_GROUP = /Confirmar remoção/;
const TROCAR_BUTTON = /^Trocar/;

function editor(
  onRemove: (draftId: string) => void = noop,
  extra: { negotiationText?: string | null; priceHint?: string | null } = {}
) {
  return (
    <ItemEditor
      canAdjustStock={false}
      canRemove
      errors={{}}
      index={0}
      item={item}
      localSearch={undefined}
      onChange={noop}
      onPick={noop}
      onRemove={onRemove}
      organizationId="org"
      priceHint={extra.priceHint ?? null}
      stock={{
        [variantId]: {
          status: "ready",
          value: {
            movingAverageCost: null,
            quantity: 6,
            variantId,
            version: 1,
          },
        },
      }}
      stockWarning={undefined}
      summaryLine={{
        draftId: "d1",
        label: "Camiseta · Preta",
        lineTotalText: "R$ 20,00",
        negotiationText: extra.negotiationText ?? null,
        priceText: "R$ 10,00",
        quantity: 2,
      }}
    />
  );
}

afterEach(cleanup);

describe("o item da venda mais curto", () => {
  it("a unidade vai no rótulo e a frase 'Preços por unidade.' não repete em cada item", () => {
    render(editor());
    expect(screen.getByLabelText("Preço cobrado (un.)")).toBeTruthy();
    expect(screen.getByLabelText("Preço de tabela (un.)")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Preços por unidade");
  });

  it("o custo desconhecido ocupa uma linha: 'Sem custo cadastrado'", () => {
    render(editor());
    expect(screen.getByText("Sem custo cadastrado")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Margem indeterminada");
  });

  it("sem aviso de preço nem negociação, não sobra linha de apoio sob os campos", () => {
    const { container } = render(editor());
    expect(
      container.querySelector('[data-slot="field-description"]')
    ).toBeNull();
  });

  it("a lixeira de uma linha com variante pede confirmação antes de remover", () => {
    const onRemove = vi.fn();
    render(editor(onRemove));
    fireEvent.click(screen.getByRole("button", { name: REMOVE_BUTTON }));
    expect(onRemove).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: CONFIRM_GROUP })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remover item" }));
    expect(onRemove).toHaveBeenCalledWith("d1");
  });

  it("'Manter item' devolve a linha com a quantidade e os preços digitados", () => {
    const onRemove = vi.fn();
    render(editor(onRemove));
    fireEvent.click(screen.getByRole("button", { name: REMOVE_BUTTON }));
    fireEvent.click(screen.getByRole("button", { name: "Manter item" }));
    expect(onRemove).not.toHaveBeenCalled();
    expect(
      (screen.getByLabelText("Preço cobrado (un.)") as HTMLInputElement).value
    ).toBe("10,00");
  });

  it("trocar a variante com a confirmação aberta fecha a confirmação", () => {
    render(editor());
    fireEvent.click(screen.getByRole("button", { name: REMOVE_BUTTON }));
    expect(screen.getByRole("group", { name: CONFIRM_GROUP })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: TROCAR_BUTTON }));
    expect(screen.queryByRole("group", { name: CONFIRM_GROUP })).toBeNull();
  });

  it("com a confirmação aberta os campos da linha continuam na tela", () => {
    render(editor());
    fireEvent.click(screen.getByRole("button", { name: REMOVE_BUTTON }));
    expect(screen.getByLabelText("Preço cobrado (un.)")).toBeTruthy();
  });
});
