// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, FormEvent } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VariantSearch } from "./sale-variant-picker";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const FIELD = "Produto ou variante";
const RETRY = "Tentar novamente";
const BEFORE = "Antes do campo";
const AFTER = "Depois do campo";

const SHIRT = {
  isDefaultVariant: true,
  listPrice: null,
  movingAverageCost: null,
  productId: "11111111-1111-4111-8111-111111111111",
  productName: "Camiseta Azul",
  productStatus: "active",
  quantity: 3,
  sku: "CAM-1",
  updatedAt: null,
  values: [],
  variantId: "22222222-2222-4222-8222-222222222222",
  version: 1,
} as InventoryBalanceEntryReadModel;

type User = ReturnType<typeof userEvent.setup>;

const localSearch = vi.fn();
const submitted = vi.fn();
const cancelled = vi.fn();

function handleSubmit(event: FormEvent) {
  event.preventDefault();
  submitted();
}

function mount(props: Partial<ComponentProps<typeof VariantSearch>> = {}) {
  render(
    <form onSubmit={handleSubmit}>
      <button type="button">{BEFORE}</button>
      <VariantSearch
        error={undefined}
        id="line"
        localSearch={localSearch}
        onPick={vi.fn()}
        organizationId="org-1"
        {...props}
      />
      {/* without something after the field, the Tab of happy-dom would reach the portaled button on its own */}
      <button type="button">{AFTER}</button>
    </form>
  );
  return userEvent.setup();
}

const field = () => screen.getByLabelText<HTMLInputElement>(FIELD);
const popup = () => document.querySelector("[data-slot=combobox-content]");
const retry = () => screen.queryByRole("button", { hidden: true, name: RETRY });
const button = (name: string) =>
  screen.getByRole("button", { hidden: true, name });

async function failedRead(
  props: Partial<ComponentProps<typeof VariantSearch>> = {}
) {
  const user = mount(props);
  if (!props.autoFocus) {
    await user.click(field());
  }
  await screen.findByRole("button", { hidden: true, name: RETRY });
  expect(document.activeElement).toBe(field());
  return user;
}

beforeEach(() => {
  localSearch.mockReset();
  submitted.mockReset();
  cancelled.mockReset();
  localSearch
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ entries: [SHIRT], more: false });
});

afterEach(() => {
  cleanup();
});

describe("Tentar novamente da lista de produtos, só pelo teclado", () => {
  it("Tab no campo leva ao botão, com a lista aberta", async () => {
    const user = await failedRead();
    await user.tab();
    expect(document.activeElement).toBe(retry());
    expect(popup()).not.toBeNull();
  });

  it.each([
    ["Enter", "{Enter}"],
    ["Espaço", " "],
  ])("%s no botão relê, sem enviar a venda", async (_name, key) => {
    const user = await failedRead();
    await user.tab();
    await user.keyboard(key);
    expect(await screen.findByRole("option")).toBeTruthy();
    expect(localSearch).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(field());
    expect(popup()).not.toBeNull();
    expect(submitted).not.toHaveBeenCalled();
  });

  it("do botão, Shift+Tab volta ao campo com a lista aberta", async () => {
    const user = await failedRead();
    await user.tab();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(field());
    expect(retry()).not.toBeNull();
  });

  it("do botão, Tab segue para o que vem depois do campo e fecha a lista", async () => {
    const user = await failedRead();
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(button(AFTER));
    await waitFor(() => expect(popup()).toBeNull());
  });

  it("do botão, Esc fecha a lista e o foco volta ao campo", async () => {
    const user = await failedRead();
    await user.tab();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(popup()).toBeNull());
    expect(document.activeElement).toBe(field());
    expect(localSearch).toHaveBeenCalledTimes(1);
  });

  it("com a lista fechada por Esc, Tab no campo vai direto para depois dele", async () => {
    const user = await failedRead();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(popup()).toBeNull());
    await user.tab();
    expect(document.activeElement).toBe(button(AFTER));
  });

  it("Shift+Tab no campo volta na página, sem passar pelo botão", async () => {
    const user = await failedRead();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(button(BEFORE));
  });
});

describe("Tentar novamente em Trocar, pelo teclado", () => {
  const changing = { autoFocus: true, onCancel: cancelled };

  it("ir ao botão e reler não cancela a troca", async () => {
    const user = await failedRead(changing);
    await user.tab();
    expect(document.activeElement).toBe(retry());
    expect(cancelled).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("option")).toBeTruthy();
    expect(cancelled).not.toHaveBeenCalled();
  });

  it.each([
    ["Esc no botão", (user: User) => user.keyboard("{Escape}")],
    ["o toque fora", (user: User) => user.click(screen.getByText(BEFORE))],
  ])("com o foco no botão, %s cancela a troca", async (_name, leave) => {
    const user = await failedRead(changing);
    await user.tab();
    expect(cancelled).not.toHaveBeenCalled();
    await leave(user);
    await waitFor(() => expect(cancelled).toHaveBeenCalled());
  });
});
