// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listCustomers = vi.fn();
const getCustomerLink = vi.fn();
const getCustomer = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: (input: unknown) => getCustomer(input),
      list: (input: unknown) => listCustomers(input),
    },
    sale: {
      getCustomerLink: (input: unknown) => getCustomerLink(input),
    },
  },
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleCustomerPanel } from "./sale-customer-panel";
import { VariantSearch } from "./sale-variant-picker";

vi.setConfig({ testTimeout: 20_000 });

const PRODUCT_EXAMPLE = "Produto, variante ou SKU";
const CUSTOMER_EXAMPLE = "Nome, telefone ou e-mail";
const PRODUCT_ERROR = "Escolha um produto.";
const CONTACT = "(11) 98888-7777";
const ROOT_PX = 16;
const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const joao: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  email: null,
  id: "a0000000-0000-4000-8000-000000000001",
  name: "João Lima",
  notes: null,
  organizationId,
  phone: "11988887777",
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
};

let groupWidth = 0;
let previousFontSize = "";

const noop = () => undefined;
const noResults = () => Promise.resolve({ entries: [], more: false });

function renderProduct(error: string | undefined) {
  render(
    <VariantSearch
      error={error}
      id="linha"
      localSearch={noResults}
      onPick={noop}
      organizationId={organizationId}
    />
  );
  return screen.getByRole<HTMLInputElement>("combobox", {
    name: "Produto ou variante",
  });
}

async function openCustomer() {
  render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <SaleCustomerPanel
        headingLevel={2}
        organizationId={organizationId}
        saleId={saleId}
      />
    </StaticOrganizationProvider>
  );
  await userEvent.click(
    await screen.findByRole("button", { name: "Associar cliente" })
  );
  const dialog = await screen.findByRole("dialog");
  const field = await within(dialog).findByRole<HTMLInputElement>("combobox", {
    name: "Cliente",
  });
  return { dialog, field };
}

const describedTexts = (field: HTMLElement) =>
  (field.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent);

beforeEach(() => {
  previousFontSize = document.documentElement.style.fontSize;
  document.documentElement.style.fontSize = `${ROOT_PX}px`;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ width: groupWidth }) as DOMRect
  );
  getCustomerLink.mockResolvedValue({
    current: { customerId: null, version: 0 },
    history: [],
    saleId,
  });
  listCustomers.mockResolvedValue({ customers: [joao] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  document.documentElement.style.fontSize = previousFontSize;
});

describe("o exemplo do campo do produto da venda", () => {
  it("abaixo de 15 rem desce para uma linha, descrita junto do erro", () => {
    groupWidth = 15 * ROOT_PX - 1;
    const field = renderProduct(PRODUCT_ERROR);
    expect(field.placeholder).toBe("Buscar");
    expect(describedTexts(field)).toEqual([PRODUCT_ERROR, PRODUCT_EXAMPLE]);
  });

  it("abaixo de 15 rem e sem erro a descrição é só o exemplo", () => {
    groupWidth = 15 * ROOT_PX - 1;
    const field = renderProduct(undefined);
    expect(describedTexts(field)).toEqual([PRODUCT_EXAMPLE]);
  });

  it("com 15 rem o exemplo fica no campo, sem linha, e a descrição é só o erro", () => {
    groupWidth = 15 * ROOT_PX;
    const field = renderProduct(PRODUCT_ERROR);
    expect(field.placeholder).toBe(PRODUCT_EXAMPLE);
    expect(describedTexts(field)).toEqual([PRODUCT_ERROR]);
    expect(screen.queryByText(PRODUCT_EXAMPLE)).toBeNull();
  });
});

describe("o exemplo do campo do cliente da venda", () => {
  it("abaixo de 15 rem desce para a linha; com o cliente escolhido a descrição é a do contato, sem linha", async () => {
    groupWidth = 15 * ROOT_PX - 1;
    const { dialog, field } = await openCustomer();
    expect(field.placeholder).toBe("Buscar");
    expect(describedTexts(field)).toEqual([CUSTOMER_EXAMPLE]);
    await userEvent.click(field);
    await userEvent.click(
      await screen.findByRole("option", { name: `${joao.name} ${CONTACT}` })
    );
    expect(describedTexts(field)).toEqual([CONTACT]);
    expect(within(dialog).queryByText(CUSTOMER_EXAMPLE)).toBeNull();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Limpar busca" })
    );
    expect(describedTexts(field)).toEqual([CUSTOMER_EXAMPLE]);
  });

  it("com 15 rem o exemplo fica no campo, sem linha nem descrição", async () => {
    groupWidth = 15 * ROOT_PX;
    const { dialog, field } = await openCustomer();
    expect(field.placeholder).toBe(CUSTOMER_EXAMPLE);
    expect(field.hasAttribute("aria-describedby")).toBe(false);
    expect(within(dialog).queryByText(CUSTOMER_EXAMPLE)).toBeNull();
  });
});
