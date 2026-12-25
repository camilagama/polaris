// @vitest-environment happy-dom
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";

const SHIRT = vi.hoisted(() => ({
  isDefaultVariant: false,
  listPrice: "59.90",
  movingAverageCost: null,
  productId: "11111111-1111-4111-8111-111111111111",
  productName: "Camiseta",
  productStatus: "active",
  quantity: 9,
  sku: null,
  updatedAt: null,
  values: [{ optionName: "color", optionValueName: "Azul" }],
  variantId: "22222222-2222-4222-8222-222222222222",
  version: 1,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: {
      listBalances: (input: { query?: string }) =>
        Promise.resolve({
          entries: input.query === "zzz" ? [] : [SHIRT],
          nextCursor: null,
        }),
    },
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
  },
}));

const { SalePage } = await import("./sale-page");

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja de teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
} as never;
const NOW = new Date("2026-11-03T15:00:00.000Z");
const SHIRT_OPTION = /Camiseta/;
const NO_MATCH = /Nenhuma variante com “zzz”/;
const METHODS = "Método de pagamento";
const CHARGED = /^Preço cobrado/;
const LISTED = /^Preço de tabela/;
const ADJUSTMENT_VALUE = /^(Valor|Percentual)$/;
const CHANGE_SHIRT = /Trocar variante de Camiseta/;

let followed: (string | null)[] = [];

// happy-dom would try to load the page: the address is kept and the screen is left by the test
function followLink(event: Event) {
  const link = (event.target as Element).closest("a");
  if (link) {
    event.preventDefault();
    followed.push(link.getAttribute("href"));
  }
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.localStorage.clear();
  window.sessionStorage.clear();
  followed = [];
  document.addEventListener("click", followLink);
});

afterEach(() => {
  document.removeEventListener("click", followLink);
  cleanup();
  vi.useRealTimers();
});

async function openSale() {
  const view = render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <SalePage />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("radiogroup", { name: METHODS });
  await act(async () => {
    await Promise.resolve();
  });
  return view;
}

const item = (index: number) =>
  within(screen.getByRole("group", { name: `Item ${index}` }));
const fieldValue = (element: HTMLElement) =>
  (element as HTMLInputElement).value;

describe("sair da Nova venda por Cadastrar produto e voltar", () => {
  it("mantém itens, preços, desconto e pagamento", async () => {
    const user = userEvent.setup();
    const sale = await openSale();

    await user.click(item(1).getByLabelText("Produto ou variante"));
    await user.click(await screen.findByRole("option", { name: SHIRT_OPTION }));
    const quantity = item(1).getByLabelText("Quantidade");
    await user.clear(quantity);
    await user.type(quantity, "2");
    const charged = item(1).getByLabelText(CHARGED);
    await user.clear(charged);
    await user.type(charged, "49,90");
    await user.click(
      screen.getByRole("button", { name: "Alterar data e ajustes" })
    );
    await user.click(screen.getByRole("button", { name: "Adicionar ajuste" }));
    await user.type(
      within(screen.getByRole("group", { name: "Ajuste 1" })).getByLabelText(
        ADJUSTMENT_VALUE
      ),
      "10"
    );
    await user.click(
      within(screen.getByRole("radiogroup", { name: METHODS })).getByRole(
        "radio",
        { name: "Dinheiro" }
      )
    );
    await user.click(screen.getByRole("button", { name: "Adicionar item" }));
    await user.type(item(2).getByLabelText("Produto ou variante"), "zzz");
    await screen.findByText(NO_MATCH);
    await user.click(
      screen.getByRole("link", { hidden: true, name: "Cadastrar produto" })
    );
    expect(followed).toEqual(["/products?novo=1"]);

    sale.unmount();
    await openSale();

    await waitFor(() =>
      expect(item(1).getByRole("button", { name: CHANGE_SHIRT })).toBeTruthy()
    );
    expect(fieldValue(item(1).getByLabelText("Quantidade"))).toBe("2");
    expect(fieldValue(item(1).getByLabelText(CHARGED))).toBe("49,90");
    expect(fieldValue(item(1).getByLabelText(LISTED))).toBe("59,90");
    expect(screen.getByRole("group", { name: "Item 2" })).toBeTruthy();
    const adjustment = within(screen.getByRole("group", { name: "Ajuste 1" }));
    expect(fieldValue(adjustment.getByLabelText(ADJUSTMENT_VALUE))).toBe("10");
    expect(
      within(screen.getByRole("radiogroup", { name: METHODS }))
        .getByRole("radio", { name: "Dinheiro" })
        .getAttribute("aria-checked")
    ).toBe("true");
  }, 30_000);
});
