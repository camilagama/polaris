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

function editor(canRemove: boolean, onRemove = noop) {
  return (
    <ItemEditor
      canAdjustStock={false}
      canRemove={canRemove}
      errors={{}}
      index={0}
      item={item}
      localSearch={undefined}
      onChange={noop}
      onPick={noop}
      onRemove={onRemove}
      organizationId="org"
      priceHint={null}
      stock={{}}
      stockWarning={undefined}
      summaryLine={undefined}
    />
  );
}

afterEach(cleanup);

describe("a confirmação de remover o item", () => {
  it("não aparece antes de a lojista tocar na lixeira", () => {
    const onRemove = vi.fn();
    render(editor(true, onRemove));
    expect(screen.getByRole("button", { name: REMOVE_BUTTON })).toBeTruthy();
    expect(screen.queryByRole("group", { name: CONFIRM_GROUP })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remover item" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Manter item" })).toBeNull();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("abre ao tocar na lixeira e fecha com 'Manter item', deixando a lixeira", () => {
    const onRemove = vi.fn();
    render(editor(true, onRemove));
    fireEvent.click(screen.getByRole("button", { name: REMOVE_BUTTON }));
    expect(screen.getByRole("group", { name: CONFIRM_GROUP })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Manter item" }));
    expect(screen.queryByRole("group", { name: CONFIRM_GROUP })).toBeNull();
    expect(screen.getByRole("button", { name: REMOVE_BUTTON })).toBeTruthy();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("some junto com a lixeira quando a linha deixa de poder ser removida", () => {
    const onRemove = vi.fn();
    const { rerender } = render(editor(true, onRemove));
    fireEvent.click(screen.getByRole("button", { name: REMOVE_BUTTON }));
    expect(screen.getByRole("group", { name: CONFIRM_GROUP })).toBeTruthy();
    rerender(editor(false, onRemove));
    expect(screen.queryByRole("group", { name: CONFIRM_GROUP })).toBeNull();
    expect(screen.queryByRole("button", { name: REMOVE_BUTTON })).toBeNull();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("não reabre sozinha quando a linha volta a poder ser removida", () => {
    const onRemove = vi.fn();
    const { rerender } = render(editor(true, onRemove));
    fireEvent.click(screen.getByRole("button", { name: REMOVE_BUTTON }));
    rerender(editor(false, onRemove));
    rerender(editor(true, onRemove));
    expect(screen.getByRole("button", { name: REMOVE_BUTTON })).toBeTruthy();
    expect(screen.queryByRole("group", { name: CONFIRM_GROUP })).toBeNull();
    expect(onRemove).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: REMOVE_BUTTON }));
    expect(screen.getByRole("group", { name: CONFIRM_GROUP })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remover item" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith("d1");
  });
});
