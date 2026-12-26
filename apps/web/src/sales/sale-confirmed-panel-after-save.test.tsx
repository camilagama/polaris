// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const listCustomers = vi.fn();
const assignCustomer = vi.fn();
const reassignCustomer = vi.fn();
const unassignCustomer = vi.fn();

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
      unassignCustomer: (input: unknown) => unassignCustomer(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ConfirmedSalePanel } from "./sale-confirmed-panel";
import type { ConfirmedSaleView } from "./sale-form-model";
import { saleDetailHref } from "./sale-history-model";

vi.setConfig({ testTimeout: 20_000 });

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ana = "a0000000-0000-4000-8000-000000000001";
const bruno = "b0000000-0000-4000-8000-000000000002";
const ASSOCIATE = { name: "Associar cliente" };
const SWITCH = { name: "Trocar cliente" };
const REMOVE = { name: "Remover cliente" };
const RETRY = { name: "Tentar novamente" };
const FIELD = { name: "Cliente" };
const TITLE = { name: "Cliente da venda" };
const ANA_OPTION = /^Ana /;
const BRUNO_OPTION = /^Bruno /;
const UNCERTAIN = /Não foi possível concluir agora/;
const HAS_CUSTOMER = /ela já tem cliente/;
const NOTE = "O método não comprova o recebimento.";

const SALE: ConfirmedSaleView = {
  headline: "Venda confirmada.",
  items: [],
  note: NOTE,
  paymentDetails: [],
  replayed: false,
  saleDetails: [],
  saleId,
  summary: { itemCount: 1 },
  totals: [],
};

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
    phone: "11988887777",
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

function renderConfirmed() {
  const panelRef = createRef<HTMLElement>();
  render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <ConfirmedSalePanel
        firstSale={false}
        organizationId={organizationId}
        panelRef={panelRef}
        sale={SALE}
      />
    </StaticOrganizationProvider>
  );
  return panelRef;
}

async function pick(dialog: HTMLElement, option: RegExp) {
  await userEvent.click(await within(dialog).findByRole("combobox", FIELD));
  await userEvent.click(await screen.findByRole("option", { name: option }));
}

async function confirmedWithAna() {
  renderConfirmed();
  await userEvent.click(screen.getByRole("button", ASSOCIATE));
  const dialog = await screen.findByRole("dialog", ASSOCIATE);
  await pick(dialog, ANA_OPTION);
  await userEvent.click(within(dialog).getByRole("button", ASSOCIATE));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await screen.findByRole("button", SWITCH);
}

async function failSwitch() {
  reassignCustomer.mockRejectedValue(new Error("offline"));
  await userEvent.click(screen.getByRole("button", SWITCH));
  const dialog = await screen.findByRole("dialog", SWITCH);
  await pick(dialog, BRUNO_OPTION);
  await userEvent.click(within(dialog).getByRole("button", SWITCH));
}

async function failRemove() {
  unassignCustomer.mockRejectedValue(new Error("offline"));
  await userEvent.click(screen.getByRole("button", REMOVE));
  const question = await screen.findByRole("dialog");
  await userEvent.click(within(question).getByRole("button", REMOVE));
}

beforeEach(() => {
  for (const mock of [
    getCustomerLink,
    getCustomer,
    listCustomers,
    assignCustomer,
    reassignCustomer,
    unassignCustomer,
  ]) {
    mock.mockReset();
  }
  getCustomerLink.mockResolvedValue(link(null, 0));
  getCustomer.mockResolvedValue(customer(ana, "Ana"));
  listCustomers.mockResolvedValue({
    customers: [customer(ana, "Ana"), customer(bruno, "Bruno")],
  });
  assignCustomer.mockResolvedValue({ changed: true, link: link(ana, 1) });
});

afterEach(cleanup);

describe("o cliente já salvo no cartão da venda confirmada", () => {
  it.each([
    ["Trocar", failSwitch],
    ["Remover", failRemove],
  ])(
    "se %s falha e a releitura também, o cartão segue o do cliente, sem voltar ao botão Associar",
    async (_action, fail) => {
      await confirmedWithAna();
      getCustomerLink.mockRejectedValue({ code: "BAD_REQUEST" });
      await fail();
      const retry = await screen.findByRole("button", RETRY);
      expect(screen.getByRole("heading", TITLE)).toBeTruthy();
      expect(screen.queryByRole("button", ASSOCIATE)).toBeNull();
      expect(screen.getByText(UNCERTAIN)).toBeTruthy();

      getCustomerLink.mockResolvedValue(link(ana, 1));
      await userEvent.click(retry);
      expect(await screen.findByRole("button", SWITCH)).toBeTruthy();
      expect(screen.getByRole("button", REMOVE)).toBeTruthy();
    }
  );

  it("na troca, se outra pessoa tira e depois põe um cliente, o diálogo fica aberto com o motivo", async () => {
    await confirmedWithAna();
    const stateChanged = Object.assign(new Error("conflito"), {
      code: "CONFLICT",
      data: { reason: "sale_customer_link_state_conflict" },
    });
    reassignCustomer.mockRejectedValue(stateChanged);
    assignCustomer.mockRejectedValue(stateChanged);
    await userEvent.click(screen.getByRole("button", SWITCH));
    const dialog = await screen.findByRole("dialog", SWITCH);
    getCustomerLink.mockResolvedValueOnce(link(null, 2));
    await pick(dialog, BRUNO_OPTION);
    await userEvent.click(within(dialog).getByRole("button", SWITCH));
    await within(dialog).findByText(HAS_CUSTOMER);

    getCustomerLink.mockResolvedValue(link(ana, 3));
    await pick(dialog, BRUNO_OPTION);
    await userEvent.click(within(dialog).getByRole("button", ASSOCIATE));
    // the card under the dialog names the version of the second reread once it has landed
    await screen.findByText("Versão 3 da atribuição.");
    expect(assignCustomer).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("dialog", SWITCH)).toBe(dialog);
    expect(within(dialog).getByText(HAS_CUSTOMER)).toBeTruthy();
  });
});

describe("o cartão da venda confirmada", () => {
  it("recebe o foco que a tela de vender lhe dá ao confirmar", () => {
    const panelRef = renderConfirmed();
    // happy-dom focuses anything; a browser only focuses a block that has a tabindex
    expect(panelRef.current?.getAttribute("tabindex")).toBe("-1");
    act(() => panelRef.current?.focus());
    expect(document.activeElement).not.toBe(document.body);
    expect(
      within(document.activeElement as HTMLElement).getByText(SALE.headline)
    ).toBeTruthy();
  });

  it("anuncia que a venda foi confirmada", () => {
    renderConfirmed();
    expect(
      screen.getAllByRole("status").map((region) => region.textContent)
    ).toContain(SALE.headline);
  });

  it("diz a nota do pagamento", () => {
    renderConfirmed();
    expect(screen.getByText(NOTE)).toBeTruthy();
  });

  it("leva ao detalhe desta venda", () => {
    renderConfirmed();
    expect(
      screen
        .getByRole("link", { name: "Ver detalhes e histórico da venda" })
        .getAttribute("href")
    ).toBe(saleDetailHref(saleId));
  });
});
