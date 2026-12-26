// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
} from "@polaris/contracts";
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
const unassignCustomer = vi.fn();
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
      unassignCustomer: (input: unknown) => unassignCustomer(input),
    },
  },
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleCustomerPanel } from "./sale-customer-panel";

vi.setConfig({ testTimeout: 20_000 });

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ana = "a0000000-0000-4000-8000-000000000001";
const ASSOCIATE = { name: "Associar cliente" };
const SWITCH = { name: "Trocar cliente" };
const REMOVE = { name: "Remover cliente" };
const SAVING = { name: "Salvando…" };
const ANA_OPTION = /^Ana /;

const ANA: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  email: null,
  id: ana,
  name: "Ana",
  notes: null,
  organizationId,
  phone: "11988887777",
  status: "active",
  updatedAt: "2026-01-01T00:00:00.000Z",
  version: 1,
};

function link(customerId: string | null): SaleCustomerLinkReadModel {
  return {
    current: { customerId, version: customerId === null ? 0 : 1 },
    history: [],
    saleId,
  };
}

const never = () => new Promise<never>(() => undefined);

function renderPanel() {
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
}

async function startRemoval() {
  getCustomerLink.mockResolvedValue(link(ana));
  unassignCustomer.mockImplementation(never);
  renderPanel();
  await userEvent.click(await screen.findByRole("button", REMOVE));
  const question = await screen.findByRole("dialog");
  await userEvent.click(within(question).getByRole("button", REMOVE));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

async function startAssociation() {
  getCustomerLink.mockResolvedValue(link(null));
  assignCustomer.mockImplementation(never);
  renderPanel();
  await userEvent.click(await screen.findByRole("button", ASSOCIATE));
  const dialog = await screen.findByRole("dialog");
  await userEvent.click(
    await within(dialog).findByRole("combobox", { name: "Cliente" })
  );
  await userEvent.click(
    await screen.findByRole("option", { name: ANA_OPTION })
  );
  await userEvent.click(within(dialog).getByRole("button", ASSOCIATE));
  return dialog;
}

beforeEach(() => {
  for (const mock of [
    getCustomerLink,
    getCustomer,
    assignCustomer,
    unassignCustomer,
    listCustomers,
  ]) {
    mock.mockReset();
  }
  getCustomer.mockResolvedValue(ANA);
  listCustomers.mockResolvedValue({ customers: [ANA] });
});

afterEach(cleanup);

describe("o cartão do cliente enquanto a remoção é salva", () => {
  it("diz Salvando… na linha de status", async () => {
    await startRemoval();
    expect(
      screen.getAllByRole("status").map((region) => region.textContent)
    ).toContain("Salvando…");
  });

  it("Trocar cliente se diz desligado e o toque não abre o diálogo", async () => {
    await startRemoval();
    const change = screen.getByRole("button", SWITCH);
    expect(change.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(change);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("o botão da remoção se diz desligado e não pergunta de novo", async () => {
    await startRemoval();
    const removing = screen.getByRole("button", SAVING);
    expect(removing.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(removing);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(unassignCustomer).toHaveBeenCalledTimes(1);
  });
});

describe("o diálogo do cliente enquanto a escolha é salva", () => {
  it("Cancelar fica desligado", async () => {
    const dialog = await startAssociation();
    const cancel = within(dialog).getByRole<HTMLButtonElement>("button", {
      name: "Cancelar",
    });
    expect(cancel.disabled).toBe(true);
    await userEvent.click(cancel);
    expect(screen.getByRole("dialog")).toBe(dialog);
  });

  it("Novo cliente fica desligado", async () => {
    const dialog = await startAssociation();
    expect(
      within(dialog).getByRole<HTMLButtonElement>("button", {
        name: "Novo cliente",
      }).disabled
    ).toBe(true);
  });
});
