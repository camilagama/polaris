// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const listCustomers = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: (input: unknown) => getCustomer(input),
      list: (input: unknown) => listCustomers(input),
    },
    sale: {
      getCustomerLink: (input: unknown) => getCustomerLink(input),
      reassignCustomer: vi.fn(),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleCustomerPanel } from "./sale-customer-panel";
import { SelectField } from "./sale-fields";

vi.setConfig({ testTimeout: 20_000 });

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const LONG_NAME =
  "Importadora e Distribuidora Aurora do Sul de Eletrônicos e Utilidades Ltda";
const ana = "a0000000-0000-4000-8000-000000000001";
const longId = "b0000000-0000-4000-8000-000000000002";

function customer(id: string, name: string) {
  return {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    email: null,
    id,
    name,
    notes: null,
    organizationId,
    phone: "+55 11 99999-0000",
    status: "active",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

function noop() {
  // onChange is not under test
}

function itemText(name: string) {
  const item = screen.getByRole("option", { name });
  const text = item.querySelector("[class*='flex-1']");
  if (text === null) {
    throw new Error("texto da opção não encontrado");
  }
  return text.className;
}

beforeEach(() => {
  for (const mock of [getCustomerLink, getCustomer, listCustomers]) {
    mock.mockReset();
  }
  getCustomerLink.mockResolvedValue({
    current: { customerId: ana, version: 1 },
    history: [],
    saleId,
  });
  getCustomer.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(customer(id, id === ana ? "Ana" : LONG_NAME))
  );
  listCustomers.mockResolvedValue({
    customers: [customer(ana, "Ana"), customer(longId, LONG_NAME)],
  });
});

afterEach(cleanup);

describe("a opção comprida quebra linha no campo de cliente e não nos selects", () => {
  it("no campo de cliente, a opção comprida quebra em linhas no menu", async () => {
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
      await screen.findByRole("button", { name: "Trocar cliente" })
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(
      await within(dialog).findByRole("combobox", { name: "Cliente" })
    );
    const option = await screen.findByRole("option", {
      name: new RegExp(`^${LONG_NAME} `),
    });
    const classes = within(option).getByText(LONG_NAME).className;
    expect(classes).toContain("[overflow-wrap:anywhere]");
    expect(classes).not.toContain("whitespace-nowrap");
  });

  it("noutro SelectField (motivos) a opção segue sem quebra", async () => {
    render(
      <SelectField
        id="motivo"
        label="Motivo"
        onChange={noop}
        options={[{ id: "damaged", label: LONG_NAME }]}
        placeholder="Sem motivo"
        value=""
      />
    );
    await userEvent.click(screen.getByRole("combobox", { name: "Motivo" }));
    await screen.findByRole("option", { name: LONG_NAME });
    const classes = itemText(LONG_NAME);
    expect(classes).toContain("whitespace-nowrap");
    expect(classes).not.toContain("break-words");
  });
});
