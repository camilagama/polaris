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
const listCustomers = vi.fn();
const assignCustomer = vi.fn();
const reassignCustomer = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: (input: unknown) => getCustomer(input),
      list: (input: unknown) => listCustomers(input),
    },
    sale: {
      assignCustomer: (input: unknown) => assignCustomer(input),
      getCustomerLink: () => getCustomerLink(),
      reassignCustomer: (input: unknown) => reassignCustomer(input),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { SaleCustomerPanel } from "./sale-customer-panel";

vi.setConfig({ testTimeout: 20_000 });

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ana = "a0000000-0000-4000-8000-000000000001";
const bruno = "b0000000-0000-4000-8000-000000000002";
const carla = "c0000000-0000-4000-8000-000000000003";
const NAMES: Record<string, string> = {
  [ana]: "Ana",
  [bruno]: "Bruno",
  [carla]: "Carla",
};
const ASSOCIATE = "Associar cliente";
const SWITCH = "Trocar cliente";
const CUSTOMER_FIELD = { name: "Cliente" };
const CURRENT_PREFIX = "Cliente atual:";
const BRUNO_OPTION = /^Bruno /;
const ANA_OPTION = /^Ana /;

function customer(id: string): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    email: null,
    id,
    name: NAMES[id] ?? id,
    notes: null,
    organizationId,
    phone: "+55 11 99999-0000",
    status: "active",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

function link(
  customerId: string | null,
  version: number
): SaleCustomerLinkReadModel {
  return { current: { customerId, version }, history: [], saleId };
}

function stateConflict() {
  return Object.assign(new Error("conflito"), {
    code: "CONFLICT",
    data: { reason: "sale_customer_link_state_conflict" },
  });
}

async function pick(dialog: HTMLElement, option: RegExp) {
  await userEvent.click(
    await within(dialog).findByRole("combobox", CUSTOMER_FIELD)
  );
  await userEvent.click(await screen.findByRole("option", { name: option }));
}

beforeEach(() => {
  for (const mock of [
    getCustomerLink,
    getCustomer,
    listCustomers,
    assignCustomer,
    reassignCustomer,
  ]) {
    mock.mockReset();
  }
  listCustomers.mockResolvedValue({
    customers: [customer(ana), customer(bruno), customer(carla)],
  });
  getCustomer.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(customer(id))
  );
});

afterEach(cleanup);

describe("Trocar cliente na venda recém-confirmada", () => {
  it("removido e posto de novo por outra pessoa, o diálogo fica aberto e nomeia o novo", async () => {
    getCustomerLink
      .mockResolvedValueOnce(link(null, 0))
      .mockResolvedValueOnce(link(null, 2))
      .mockResolvedValue(link(carla, 3));
    assignCustomer
      .mockResolvedValueOnce({ changed: true, link: link(ana, 1) })
      .mockRejectedValueOnce(stateConflict());
    reassignCustomer.mockRejectedValueOnce(stateConflict());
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
          afterSale
          headingLevel={2}
          organizationId={organizationId}
          saleId={saleId}
        />
      </StaticOrganizationProvider>
    );
    const first = await screen.findByRole("dialog");
    await pick(first, ANA_OPTION);
    await userEvent.click(
      within(first).getByRole("button", { name: ASSOCIATE })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await userEvent.click(screen.getByRole("button", { name: SWITCH }));
    const dialog = await screen.findByRole("dialog");
    await pick(dialog, BRUNO_OPTION);
    await userEvent.click(within(dialog).getByRole("button", { name: SWITCH }));
    await userEvent.click(
      await within(dialog).findByRole("button", { name: ASSOCIATE })
    );

    await waitFor(() =>
      expect(
        within(dialog).queryByText(CURRENT_PREFIX)?.parentElement?.textContent
      ).toBe(`${CURRENT_PREFIX} Carla`)
    );
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(within(dialog).getByRole("heading").textContent).toBe(SWITCH);
    expect(
      within(dialog).getByRole<HTMLInputElement>("combobox", CUSTOMER_FIELD)
        .value
    ).toBe("Bruno");
    expect(reassignCustomer).toHaveBeenCalledTimes(1);
    expect(assignCustomer).toHaveBeenCalledTimes(2);

    reassignCustomer.mockResolvedValue({ changed: true, link: link(bruno, 4) });
    await userEvent.click(within(dialog).getByRole("button", { name: SWITCH }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(reassignCustomer).toHaveBeenLastCalledWith({
      customerId: bruno,
      expectedVersion: 3,
      organizationId,
      saleId,
    });
  });
});
