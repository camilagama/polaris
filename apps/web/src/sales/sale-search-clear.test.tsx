// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  InventoryBalanceEntryReadModel,
  SaleCustomerLinkReadModel,
} from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import type { FormEvent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SearchField } from "@/ui/search-field";

const mocks = vi.hoisted(() => ({
  assignCustomer: vi.fn(),
  getCustomer: vi.fn(),
  getCustomerLink: vi.fn(),
  listBalances: vi.fn(),
  listCustomers: vi.fn(),
  reassignCustomer: vi.fn(),
}));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: (input: unknown) => mocks.getCustomer(input),
      list: (input: unknown) => mocks.listCustomers(input),
    },
    inventory: {
      listBalances: (input: unknown) => mocks.listBalances(input),
    },
    sale: {
      assignCustomer: (input: unknown) => mocks.assignCustomer(input),
      getCustomerLink: (input: unknown) => mocks.getCustomerLink(input),
      reassignCustomer: (input: unknown) => mocks.reassignCustomer(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleCustomerPanel } from "./sale-customer-panel";
import type { ItemDraft } from "./sale-form-model";
import { ItemEditor } from "./sale-item-editor";
import { VariantSearch } from "./sale-variant-picker";

vi.setConfig({ testTimeout: 20_000 });

const CLEAR = "Limpar busca";
const PRODUCT_FIELD = "Produto ou variante";
const BEFORE = "Antes do campo";
const AFTER = "Depois do campo";
const SWAP = /Trocar variante de/;
const BLUE_OPTION = /Azul/;
const ANA_OPTION = /^Ana /;
const NO_MATCH = /Nenhuma variante com “zzz”/;
const HIDDEN_NATIVE_MARK = [
  "[&::-webkit-search-cancel-button]:hidden",
  "[&::-webkit-search-cancel-button]:appearance-none",
];
const PHONE = "(11) 98888-7777";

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
const groupOf = (input: HTMLElement) => {
  const group = input.closest<HTMLElement>("[data-slot=input-group]");
  if (!group) {
    throw new Error("the field is not in an input group");
  }
  return group;
};
// by label, not by role: with the list open Base UI hides what is outside the field from assistive technology
const queryClear = (input: HTMLElement) =>
  within(groupOf(input)).queryByLabelText<HTMLButtonElement>(CLEAR);
const clearOf = (input: HTMLElement) =>
  within(groupOf(input)).getByLabelText<HTMLButtonElement>(CLEAR);
const named = (name: string) =>
  screen.getByRole("button", { hidden: true, name });

/** The button of the list searches, to compare the drawing with. */
function listSearchButton() {
  const holder = document.createElement("div");
  holder.innerHTML = renderToStaticMarkup(
    <SearchField label="Buscar produto" onValueChange={noop} value="x" />
  );
  const button = holder.querySelector("button");
  if (!button) {
    throw new Error("the list search draws no button");
  }
  return button;
}

function expectSameDrawing(button: HTMLButtonElement) {
  const reference = listSearchButton();
  expect(button.className).toBe(reference.className);
  expect(button.innerHTML).toBe(reference.innerHTML);
  expect(button.type).toBe("button");
}

function expectNativeMarkHidden(input: HTMLInputElement) {
  for (const token of HIDDEN_NATIVE_MARK) {
    expect(input.classList.contains(token)).toBe(true);
  }
}

/** The three ways the button is used; Tab starts on the field. */
const USES: [string, (user: UserEvent, button: HTMLElement) => unknown][] = [
  ["clique", (user, button) => user.click(button)],
  [
    "toque",
    (user, button) => user.pointer({ keys: "[TouchA]", target: button }),
  ],
  [
    "Tab e Enter",
    async (user) => {
      await user.tab();
      await user.keyboard("{Enter}");
    },
  ],
];

function searchInSale({
  localSearch,
  onCancel,
}: {
  localSearch?: () => Promise<{
    entries: InventoryBalanceEntryReadModel[];
    more: boolean;
  }>;
  onCancel?: () => void;
} = {}) {
  const submitted = vi.fn((event: FormEvent) => event.preventDefault());
  const tree = (disabled: boolean) => (
    <form onSubmit={submitted}>
      <button type="button">{BEFORE}</button>
      <fieldset disabled={disabled}>
        <VariantSearch
          error={undefined}
          id="line"
          localSearch={localSearch}
          onCancel={onCancel}
          onPick={noop}
          organizationId="org-1"
        />
      </fieldset>
      <button type="button">{AFTER}</button>
    </form>
  );
  const view = render(tree(false));
  return {
    lock: () => view.rerender(tree(true)),
    submitted,
    user: userEvent.setup(),
  };
}

/** A line with its variant chosen, on which "Trocar" opened the search again. */
async function changingLine() {
  const submitted = vi.fn((event: FormEvent) => event.preventDefault());
  render(
    <form onSubmit={submitted}>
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
    </form>
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: SWAP }));
  await screen.findByRole("option", { name: BLUE_OPTION });
  await user.type(field(), "azul");
  expect(document.activeElement).toBe(field());
  return { submitted, user };
}

const stillSearching = () => {
  expect(screen.queryByRole("button", { hidden: true, name: SWAP })).toBeNull();
  expect(screen.queryByLabelText(PRODUCT_FIELD)).not.toBeNull();
};
const changeLeft = async () => {
  const swap = await screen.findByRole("button", { name: SWAP });
  await waitFor(() => expect(document.activeElement).toBe(swap));
};
/** Lets the dismissals that Base UI leaves to a later task, and the focus given back after them, happen. */
const settle = () => new Promise((resolve) => window.setTimeout(resolve, 20));

beforeEach(() => {
  for (const mock of Object.values(mocks)) {
    mock.mockReset();
  }
  mocks.listBalances.mockImplementation((input: { query?: string }) =>
    Promise.resolve({
      entries: input.query === "zzz" ? [] : [BLUE_ENTRY],
      nextCursor: null,
    })
  );
});

afterEach(cleanup);

describe("Produto ou variante: Limpar busca", () => {
  it("AC-1: só existe com texto, no fim do campo, no desenho das buscas de lista", async () => {
    const { user } = searchInSale();
    expect(queryClear(field())).toBeNull();
    await user.type(field(), "azul");
    const button = clearOf(field());
    expectSameDrawing(button);
    expect(field().nextElementSibling).toBe(button);
    await user.clear(field());
    expect(queryClear(field())).toBeNull();
  });

  it("AC-3: a marca de limpar do navegador fica escondida", () => {
    searchInSale();
    expectNativeMarkHidden(field());
  });

  it.each(USES)(
    "AC-4: %s esvazia o campo, deixa o foco nele e não envia a venda",
    async (_name, use) => {
      const { submitted, user } = searchInSale();
      await user.type(field(), "azul");
      await use(user, clearOf(field()));
      expect(field().value).toBe("");
      expect(document.activeElement).toBe(field());
      expect(queryClear(field())).toBeNull();
      expect(submitted).not.toHaveBeenCalled();
    }
  );

  it("AC-4: o clique com a lista aberta a deixa aberta, como apagar o texto", async () => {
    const { user } = searchInSale();
    await user.type(field(), "azul");
    await screen.findByRole("option", { name: BLUE_OPTION });
    await user.click(clearOf(field()));
    await settle();
    expect(popup()).not.toBeNull();
  });

  it("AC-7: com as opções na lista, o Tab do campo vai ao botão e a lista fecha; o seguinte sai do campo", async () => {
    const { user } = searchInSale();
    await user.type(field(), "azul");
    await screen.findByRole("option", { name: BLUE_OPTION });
    await user.tab();
    expect(document.activeElement).toBe(clearOf(field()));
    await waitFor(() => expect(popup()).toBeNull());
    await user.tab();
    expect(document.activeElement).toBe(named(AFTER));
  });

  it("AC-7: com 'Cadastrar produto' na lista aberta, o Tab vai a ele; dele, ao botão do campo", async () => {
    const { user } = searchInSale();
    await user.type(field(), "zzz");
    await screen.findByText(NO_MATCH);
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("link", { hidden: true, name: "Cadastrar produto" })
    );
    await user.tab();
    expect(document.activeElement).toBe(clearOf(field()));
    await user.tab();
    expect(document.activeElement).toBe(named(AFTER));
  });

  it("AC-7: com 'Tentar novamente' na lista aberta, o Tab vai a ele", async () => {
    const { user } = searchInSale({
      localSearch: () => Promise.reject(new Error("offline")),
    });
    await user.type(field(), "azul");
    await screen.findByRole("button", {
      hidden: true,
      name: "Tentar novamente",
    });
    await user.tab();
    expect(document.activeElement).toBe(named("Tentar novamente"));
    await user.tab();
    expect(document.activeElement).toBe(clearOf(field()));
  });

  it.each([
    ["com opções na lista", "azul", 0],
    ["com 'Cadastrar produto' na lista", "zzz", 1],
  ])(
    "AC-6: %s, a troca só é cancelada ao sair do botão, uma vez",
    async (_name, text, stops) => {
      const cancelled = vi.fn();
      const { user } = searchInSale({ onCancel: cancelled });
      await user.type(field(), text);
      await (stops === 0
        ? screen.findByRole("option", { name: BLUE_OPTION })
        : screen.findByText(NO_MATCH));
      for (let stop = 0; stop <= stops; stop += 1) {
        // biome-ignore lint/performance/noAwaitInLoops: each Tab starts where the previous one left the focus
        await user.tab();
        await settle();
      }
      expect(document.activeElement).toBe(clearOf(field()));
      expect(cancelled).not.toHaveBeenCalled();
      await user.tab();
      await settle();
      expect(document.activeElement).toBe(named(AFTER));
      expect(cancelled).toHaveBeenCalledTimes(1);
    }
  );

  it("AC-8: com o campo desligado o botão não muda nada", async () => {
    const { lock, user } = searchInSale();
    await user.type(field(), "azul");
    await user.keyboard("{Escape}");
    lock();
    const button = clearOf(field());
    expect(button.closest("fieldset")?.disabled).toBe(true);
    await user.click(button);
    expect(field().value).toBe("azul");
  });
});

describe("Trocar um item: o botão é parte do campo", () => {
  it.each(USES)(
    "AC-6: %s limpa, a linha segue em busca e o foco volta ao campo",
    async (_name, use) => {
      const { submitted, user } = await changingLine();
      await use(user, clearOf(field()));
      await settle();
      stillSearching();
      expect(field().value).toBe("");
      expect(document.activeElement).toBe(field());
      expect(submitted).not.toHaveBeenCalled();
    }
  );

  it.each(USES.slice(0, 2))(
    "AC-6: %s com a lista reaberta sobre o botão já desenhado não cancela a troca",
    async (_name, use) => {
      const { user } = await changingLine();
      await user.tab();
      await waitFor(() => expect(popup()).toBeNull());
      await user.tab({ shift: true });
      await user.click(field());
      await screen.findByRole("option", { name: BLUE_OPTION });
      await use(user, clearOf(field()));
      await settle();
      stillSearching();
      expect(field().value).toBe("");
      expect(document.activeElement).toBe(field());
    }
  );

  it("AC-6: ir ao botão por Tab não cancela a troca", async () => {
    const { user } = await changingLine();
    await user.tab();
    expect(document.activeElement).toBe(clearOf(field()));
    await settle();
    stillSearching();
  });

  it.each([
    ["Tab para depois dele", (user: UserEvent) => user.tab()],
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
  ])("do botão, %s sai da busca e cancela a troca", async (_name, leave) => {
    const { user } = await changingLine();
    await user.tab();
    await settle();
    stillSearching();
    await leave(user);
    expect(await screen.findByRole("button", { name: SWAP })).toBeTruthy();
  });

  it("do botão, Shift+Tab volta ao campo sem cancelar; sair dele depois cancela", async () => {
    const { user } = await changingLine();
    await user.tab();
    await settle();
    await user.tab({ shift: true });
    await settle();
    expect(document.activeElement).toBe(field());
    stillSearching();
    await user.click(screen.getByText(BEFORE));
    expect(await screen.findByRole("button", { name: SWAP })).toBeTruthy();
  });

  it.each([
    ["o clique", "[MouseLeft]"],
    ["o toque", "[TouchA]"],
  ])(
    "com o foco no botão, %s na faixa do campo leva ao texto sem cancelar",
    async (_name, keys) => {
      const { user } = await changingLine();
      await user.tab();
      await settle();
      await user.pointer({ keys, target: groupOf(field()) });
      await settle();
      stillSearching();
      expect(document.activeElement).toBe(field());
    }
  );

  it("a janela que perde o foco com ele no botão não cancela", async () => {
    const { user } = await changingLine();
    await user.tab();
    await settle();
    // the window goes away: the blur names no next element and the button stays the active one
    fireEvent.focusOut(clearOf(field()), { relatedTarget: null });
    stillSearching();
  });

  it("depois de limpar pelo teclado, Esc no campo ainda cancela e o foco vai a Trocar", async () => {
    const { user } = await changingLine();
    await user.tab();
    await user.keyboard("{Enter}");
    await settle();
    stillSearching();
    await user.keyboard("{Escape}");
    await changeLeft();
  });
});

function customer(id: string, name: string): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    email: null,
    id,
    name,
    notes: null,
    organizationId: "org_1",
    phone: "11988887777",
    status: "active",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

const ANA = customer("a0000000-0000-4000-8000-000000000001", "Ana");
const BRUNO = customer("b0000000-0000-4000-8000-000000000002", "Bruno");
const SALE = "77777777-7777-4777-8777-777777777777";

const link = (customerId: string | null): SaleCustomerLinkReadModel => ({
  current: { customerId, version: customerId === null ? 0 : 1 },
  history: [],
  saleId: SALE,
});

/** The dialog of the sale just confirmed (the "Nova venda" screen) or of the detail of a sale. */
async function openCustomerDialog({
  afterSale,
  current,
}: {
  afterSale: boolean;
  current: CustomerReadModel | null;
}) {
  mocks.getCustomerLink.mockResolvedValue(link(current?.id ?? null));
  mocks.getCustomer.mockResolvedValue(current);
  mocks.listCustomers.mockResolvedValue({ customers: [ANA, BRUNO] });
  render(
    <StaticOrganizationProvider
      organization={{
        id: "org_1",
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <SaleCustomerPanel
        afterSale={afterSale}
        headingLevel={2}
        organizationId="org_1"
        saleId={SALE}
      />
    </StaticOrganizationProvider>
  );
  const user = userEvent.setup();
  const title = current ? "Trocar cliente" : "Associar cliente";
  if (!afterSale) {
    await user.click(await screen.findByRole("button", { name: title }));
  }
  const dialog = await screen.findByRole("dialog", { name: title });
  const input = await within(dialog).findByRole<HTMLInputElement>("combobox", {
    name: "Cliente",
  });
  const send = () =>
    within(dialog).getByRole("button", { hidden: true, name: title });
  return { dialog, input, send, user };
}

async function pickAna(user: UserEvent, input: HTMLInputElement) {
  await user.click(input);
  await user.click(await screen.findByRole("option", { name: ANA_OPTION }));
  expect(input.value).toBe("Ana");
}

describe.each([
  ["na Nova venda (venda recém-confirmada)", true, null],
  ["no diálogo Associar cliente", false, null],
  ["no diálogo Trocar cliente", false, BRUNO],
] as const)("Cliente %s: Limpar busca", (_name, afterSale, current) => {
  const open = () => openCustomerDialog({ afterSale, current });

  it("AC-2 e AC-3: só existe com texto, no desenho das buscas de lista e sem a marca do navegador", async () => {
    const { input, user } = await open();
    expectNativeMarkHidden(input);
    expect(queryClear(input)).toBeNull();
    await user.type(input, "an");
    expectSameDrawing(clearOf(input));
    await user.clear(input);
    expect(queryClear(input)).toBeNull();
    await pickAna(user, input);
    expectSameDrawing(clearOf(input));
  });

  it.each(USES)(
    "AC-4 e AC-5: %s tira o nome, a escolha e o contato, sem enviar nem fechar",
    async (_way, use) => {
      const { dialog, input, send, user } = await open();
      await pickAna(user, input);
      expect(within(dialog).getByText(PHONE)).toBeTruthy();
      expect(send().getAttribute("aria-disabled")).toBeNull();
      input.focus();
      await use(user, clearOf(input));
      await settle();
      expect(input.value).toBe("");
      expect(document.activeElement).toBe(input);
      expect(queryClear(input)).toBeNull();
      expect(within(dialog).queryByText(PHONE)).toBeNull();
      expect(send().getAttribute("aria-disabled")).toBe("true");
      expect(screen.getByRole("dialog", { hidden: true })).toBe(dialog);
      expect(mocks.assignCustomer).not.toHaveBeenCalled();
      expect(mocks.reassignCustomer).not.toHaveBeenCalled();
    }
  );

  it("AC-4: o clique com a lista aberta a deixa aberta, como apagar o texto", async () => {
    const { input, user } = await open();
    await user.type(input, "an");
    await screen.findByRole("option", { name: ANA_OPTION });
    await user.click(clearOf(input));
    await settle();
    expect(popup()).not.toBeNull();
    expect(input.value).toBe("");
  });

  it("AC-7: com texto, o Tab do campo vai ao botão", async () => {
    const { input, user } = await open();
    await user.type(input, "an");
    await user.tab();
    expect(document.activeElement).toBe(clearOf(input));
    await waitFor(() => expect(popup()).toBeNull());
  });

  it("AC-7: com 'Novo cliente' na lista aberta, o Tab vai a ele; dele, ao botão do campo", async () => {
    const { input, user } = await open();
    await user.type(input, "Zeca");
    await screen.findByText("Nenhum cliente com “Zeca”.");
    const inList = () =>
      within(popup() as HTMLElement).getByRole("button", {
        name: "Novo cliente",
      });
    await user.tab();
    expect(document.activeElement).toBe(inList());
    await user.tab();
    expect(document.activeElement).toBe(clearOf(input));
  });
});

describe("Cliente com a venda já confirmada", () => {
  it("AC-5: o botão não troca o cliente atual da venda", async () => {
    const { input, send, user } = await openCustomerDialog({
      afterSale: false,
      current: BRUNO,
    });
    await pickAna(user, input);
    await user.click(clearOf(input));
    await user.click(send());
    expect(mocks.reassignCustomer).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const panel = screen.getByRole("group", { name: "Cliente da venda" });
    expect(within(panel).getByRole("status").textContent).toBe("Bruno");
    expect(mocks.reassignCustomer).not.toHaveBeenCalled();
  });

  it("AC-8: com o envio em andamento, o botão não muda nada", async () => {
    mocks.assignCustomer.mockReturnValue(new Promise(() => undefined));
    const { input, send, user } = await openCustomerDialog({
      afterSale: false,
      current: null,
    });
    await pickAna(user, input);
    await user.click(send());
    await waitFor(() => expect(input.disabled).toBe(true));
    const button = clearOf(input);
    expect(button.disabled).toBe(true);
    await user.click(button);
    expect(input.value).toBe("Ana");
  });
});
