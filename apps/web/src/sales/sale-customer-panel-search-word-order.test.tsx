// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const assignCustomer = vi.fn();
const reassignCustomer = vi.fn();
const listCustomers = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: (input: unknown) => getCustomer(input),
      list: (input: unknown) => listCustomers(input),
    },
    sale: {
      assignCustomer: (input: unknown) => assignCustomer(input),
      getCustomerLink: (input: unknown) => getCustomerLink(input),
      reassignCustomer: (input: unknown) => reassignCustomer(input),
    },
  },
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleCustomerPanel } from "./sale-customer-panel";

vi.setConfig({ testTimeout: 20_000 });

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ASSOCIATE = "Associar cliente";
const SWITCH = "Trocar cliente";

const mariaSilva = "a0000000-0000-4000-8000-000000000001";
const mariaSouza = "b0000000-0000-4000-8000-000000000002";
const current = "c0000000-0000-4000-8000-000000000003";

function customer(id: string, name: string, phone: string): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    email: null,
    id,
    name,
    notes: null,
    organizationId,
    phone,
    status: "active",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

const CUSTOMERS = [
  customer(mariaSilva, "Maria de Souza Silva", "11988887777"),
  customer(mariaSouza, "Maria Souza", "11900001234"),
  customer(current, "João Lima", "11955554444"),
];

const SILVA_OPTION = "Maria de Souza Silva (11) 98888-7777";

function link(customerId: string | null) {
  return {
    current: { customerId, version: customerId === null ? 0 : 1 },
    history: [],
    saleId,
  };
}

async function openChoice(name = ASSOCIATE) {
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
  await userEvent.click(await screen.findByRole("button", { name }));
  const dialog = await screen.findByRole("dialog");
  const field = await within(dialog).findByRole<HTMLInputElement>("combobox", {
    name: "Cliente",
  });
  return { dialog, field };
}

function optionNames() {
  return screen
    .queryAllByRole("option")
    .map((option) =>
      Array.from(option.querySelectorAll("span span"), (line) =>
        line.textContent?.trim()
      ).join(" ")
    );
}

async function search(field: HTMLInputElement, typed: string) {
  await userEvent.clear(field);
  await userEvent.type(field, typed);
}

beforeEach(() => {
  for (const mock of [
    getCustomerLink,
    getCustomer,
    assignCustomer,
    reassignCustomer,
    listCustomers,
  ]) {
    mock.mockReset();
  }
  listCustomers.mockResolvedValue({ customers: CUSTOMERS });
});

afterEach(cleanup);

describe("a busca do cliente da venda por palavras em qualquer ordem", () => {
  it.each([
    [ASSOCIATE, "maria silva", null],
    [ASSOCIATE, "silva maria", null],
    [SWITCH, "maria silva", current],
    [SWITCH, "silva maria", current],
  ])(
    "AC-2: %s, %j acha Maria de Souza Silva e não acha Maria Souza",
    async (name, typed, linked) => {
      getCustomerLink.mockResolvedValue(link(linked));
      getCustomer.mockImplementation(({ id }: { id: string }) =>
        Promise.resolve(CUSTOMERS.find((entry) => entry.id === id))
      );
      const { field } = await openChoice(name);
      await search(field, typed);

      await waitFor(() => expect(optionNames()).toEqual([SILVA_OPTION]));
    }
  );
});
