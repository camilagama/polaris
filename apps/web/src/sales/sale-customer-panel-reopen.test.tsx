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

const BRUNO_OPTION = /^Bruno /;
const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const reassignCustomer = vi.fn();
const listCustomers = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      get: (input: unknown) => getCustomer(input),
      list: (input: unknown) => listCustomers(input),
    },
    sale: {
      getCustomerLink: (input: unknown) => getCustomerLink(input),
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
const SWITCH = "Trocar cliente";
const RETRY = "Tentar novamente";
const SHORT_REFUSAL =
  "Outra pessoa alterou o cliente desta venda. Nada foi alterado agora. Revise e tente novamente.";

function customer(id: string, name: string): CustomerReadModel {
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

const LINK: SaleCustomerLinkReadModel = {
  current: { customerId: ana, version: 1 },
  history: [],
  saleId,
};

const VERSION_CONFLICT = Object.assign(new Error("conflito"), {
  code: "CONFLICT",
  data: { reason: "sale_customer_link_version_conflict" },
});

function renderPanel() {
  return render(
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

async function chooseBrunoAndSubmit(): Promise<void> {
  await userEvent.click(await screen.findByRole("button", { name: SWITCH }));
  const dialog = await screen.findByRole("dialog");
  await userEvent.click(
    await within(dialog).findByRole("combobox", { name: "Cliente" })
  );
  await userEvent.click(
    await screen.findByRole("option", { name: BRUNO_OPTION })
  );
  await userEvent.click(within(dialog).getByRole("button", { name: SWITCH }));
}

function pageText() {
  return document.body.textContent ?? "";
}

beforeEach(() => {
  for (const mock of [
    getCustomerLink,
    getCustomer,
    reassignCustomer,
    listCustomers,
  ]) {
    mock.mockReset();
  }
  getCustomer.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(customer(id, id === ana ? "Ana" : "Bruno"))
  );
  listCustomers.mockResolvedValue({
    customers: [customer(ana, "Ana"), customer(bruno, "Bruno")],
  });
});

afterEach(cleanup);

describe("o diálogo de escolha depois de uma releitura do vínculo que falhou", () => {
  it("não abre sozinho quando a leitura dá certo, e guarda o cliente escolhido", async () => {
    reassignCustomer.mockRejectedValue(VERSION_CONFLICT);
    getCustomerLink
      .mockResolvedValueOnce(LINK)
      .mockRejectedValueOnce(new Error("leitura falhou"))
      .mockResolvedValue(LINK);
    renderPanel();
    await chooseBrunoAndSubmit();

    await userEvent.click(await screen.findByRole("button", { name: RETRY }));
    await screen.findByRole("button", { name: SWITCH });

    await new Promise<void>((done) => setImmediate(done));
    expect(getCustomerLink).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(pageText()).toContain(SHORT_REFUSAL);

    await userEvent.click(screen.getByRole("button", { name: SWITCH }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole<HTMLInputElement>("combobox", {
        name: "Cliente",
      }).value
    ).toBe("Bruno");
  });

  it("sem a falha de leitura, a recusa mantém o diálogo aberto com o erro dentro", async () => {
    reassignCustomer.mockRejectedValue(VERSION_CONFLICT);
    getCustomerLink.mockResolvedValue(LINK);
    renderPanel();
    await chooseBrunoAndSubmit();

    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(within(dialog).getByRole("alert").textContent).toContain(
        "Outra pessoa alterou o cliente desta venda. Recarregamos o estado atual;"
      )
    );
    expect(screen.queryByRole("button", { name: RETRY })).toBeNull();
  });
});
