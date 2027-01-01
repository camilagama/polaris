// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ listBalances: vi.fn() }));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: unknown) => mocks.listBalances(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

import type { ItemDraft } from "./sale-form-model";
import { ItemEditor } from "./sale-item-editor";

const PRODUCT_FIELD = "Produto ou variante";
const BEFORE = "Antes do campo";
const SWAP = /Trocar variante de/;
const BLUE_OPTION = /Azul/;
const PRODUCT_ID = "11111111-1111-4111-8111-111111111111";
const BLUE = "22222222-2222-4222-8222-222222222222";

const BLUE_ENTRY = {
  isDefaultVariant: false,
  listPrice: "59.90",
  movingAverageCost: null,
  productId: PRODUCT_ID,
  productName: "Camiseta",
  productStatus: "active",
  quantity: 9,
  sku: null,
  updatedAt: null,
  values: [{ optionName: "color", optionValueName: "Azul" }],
  variantId: BLUE,
  version: 1,
} as InventoryBalanceEntryReadModel;

const ITEM: ItemDraft = {
  chargedUnitPrice: "49,90",
  draftId: "d1",
  label: "Camiseta · Azul",
  listedUnitPrice: "59,90",
  productId: PRODUCT_ID,
  quantity: "1",
  variantId: BLUE,
};

const noop = () => undefined;
const field = () => screen.getByLabelText<HTMLInputElement>(PRODUCT_FIELD);
const popup = () => document.querySelector("[data-slot=combobox-content]");
const band = () => {
  const group = field().closest<HTMLElement>("[data-slot=input-group]");
  if (!group) {
    throw new Error("the field is not in an input group");
  }
  return group;
};
/** Lets the dismissals that Base UI leaves to a later task happen. */
const settle = () => new Promise((resolve) => window.setTimeout(resolve, 20));

async function changingLine() {
  render(
    <>
      <p>{BEFORE}</p>
      <ItemEditor
        canAdjustStock
        canRemove={false}
        errors={{}}
        index={0}
        item={ITEM}
        localSearch={undefined}
        onChange={noop}
        onPick={noop}
        onRemove={noop}
        organizationId="org"
        priceHint={null}
        stock={{}}
        stockWarning={undefined}
        summaryLine={undefined}
      />
    </>
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: SWAP }));
  await screen.findByRole("option", { name: BLUE_OPTION });
  await user.type(field(), "azul");
  return user;
}

beforeEach(() => {
  mocks.listBalances.mockReset();
  mocks.listBalances.mockResolvedValue({
    entries: [BLUE_ENTRY],
    nextCursor: null,
  });
});

afterEach(cleanup);

const POINTERS = [
  ["o clique", "[MouseLeft]"],
  ["o toque", "[TouchA]"],
] as const;

describe("Trocar um item: o contorno do campo é parte do campo", () => {
  it.each(POINTERS)(
    "com a lista aberta, %s no contorno mantém a troca, o texto e a lista",
    async (_name, keys) => {
      const user = await changingLine();
      await user.pointer({ keys, target: band() });
      await settle();
      expect(screen.queryByRole("button", { name: SWAP })).toBeNull();
      expect(field().value).toBe("azul");
      expect(document.activeElement).toBe(field());
      expect(popup()).not.toBeNull();
    }
  );

  it.each([
    ["Esc", (user: UserEvent) => user.keyboard("{Escape}")],
    [
      "o clique fora",
      (user: UserEvent) => user.click(screen.getByText(BEFORE)),
    ],
    [
      "o toque fora",
      (user: UserEvent) =>
        user.pointer({
          keys: "[TouchA]",
          target: screen.getByText(BEFORE),
        }),
    ],
    [
      "Tab para fora",
      async (user: UserEvent) => {
        // the first Tab stops on "Limpar busca"
        await user.tab();
        await user.tab();
      },
    ],
  ])(
    "depois de um aperto no contorno, %s ainda cancela a troca",
    async (_name, leave) => {
      const user = await changingLine();
      await user.pointer({ keys: "[MouseLeft]", target: band() });
      await settle();
      await leave(user);
      expect(await screen.findByRole("button", { name: SWAP })).toBeTruthy();
    }
  );

  it.each(POINTERS)(
    "com a lista fechada, %s no contorno mantém a troca e o texto",
    async (_name, keys) => {
      const user = await changingLine();
      await user.tab();
      await waitFor(() => expect(popup()).toBeNull());
      await user.tab({ shift: true });
      await user.pointer({ keys, target: band() });
      await settle();
      expect(screen.queryByRole("button", { name: SWAP })).toBeNull();
      expect(field().value).toBe("azul");
      expect(document.activeElement).toBe(field());
    }
  );

  it("com o foco em 'Cadastrar produto' na lista, o aperto no contorno não o solta para a página", async () => {
    mocks.listBalances.mockImplementation((input: { query?: string }) =>
      Promise.resolve({
        entries: input.query === "zzz" ? [] : [BLUE_ENTRY],
        nextCursor: null,
      })
    );
    const user = await changingLine();
    await user.clear(field());
    await user.type(field(), "zzz");
    const action = await screen.findByRole("link", {
      hidden: true,
      name: "Cadastrar produto",
    });
    await user.tab();
    expect(document.activeElement).toBe(action);
    // the button held down: what the focus does before the click takes it to the field
    await user.pointer({ keys: "[MouseLeft>]", target: band() });
    expect(document.activeElement).toBe(action);
    await user.pointer("[/MouseLeft]");
    await settle();
    expect(screen.queryByRole("button", { name: SWAP })).toBeNull();
    expect(field().value).toBe("zzz");
    expect(document.activeElement).toBe(field());
  });
});
