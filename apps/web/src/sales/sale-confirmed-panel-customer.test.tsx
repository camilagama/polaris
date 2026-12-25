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
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCustomerLink = vi.fn();
const getCustomer = vi.fn();
const listCustomers = vi.fn();
const assignCustomer = vi.fn();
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
      unassignCustomer: (input: unknown) => unassignCustomer(input),
    },
  },
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { ConfirmedSalePanel } from "./sale-confirmed-panel";
import type { ConfirmedSaleView } from "./sale-form-model";

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ana = "a0000000-0000-4000-8000-000000000001";
const ASSOCIATE = { name: "Associar cliente" };
const SWITCH = { name: "Trocar cliente" };
const REMOVE = { name: "Remover cliente" };
const RETRY = { name: "Tentar novamente" };
const FIELD = { name: "Cliente" };
const PANEL_TITLE = { name: "Cliente da venda" };
const LOADING = "Carregando clientes…";
const ANA_OPTION = /^Ana /;
const UNCERTAIN = /Não foi possível concluir agora/;

const SALE: ConfirmedSaleView = {
  headline: "Venda confirmada.",
  items: [],
  note: "O método não comprova o recebimento.",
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
    phone: "+55 11 99999-0000",
    status: "active",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

function link(
  customerId: string | null,
  version = customerId === null ? 0 : 1
): SaleCustomerLinkReadModel {
  return {
    current: { customerId, version },
    history:
      version === 0
        ? []
        : [
            {
              action: "assign",
              createdAt: "2026-05-01T12:00:00.000Z",
              customerId: ana,
              version: 1,
            },
          ],
    saleId,
  };
}

function renderConfirmed() {
  return render(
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
        panelRef={createRef()}
        sale={SALE}
      />
    </StaticOrganizationProvider>
  );
}

const never = () => new Promise<never>(() => undefined);

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const associateButton = () => screen.getByRole("button", ASSOCIATE);

async function tapAssociate() {
  await userEvent.click(associateButton());
  return await screen.findByRole("dialog", ASSOCIATE);
}

async function pickAna(dialog: HTMLElement) {
  await userEvent.click(await within(dialog).findByRole("combobox", FIELD));
  await userEvent.click(
    await screen.findByRole("option", { name: ANA_OPTION })
  );
}

const submit = (dialog: HTMLElement) =>
  userEvent.click(within(dialog).getByRole("button", ASSOCIATE));

async function expectClosedOnTheButton() {
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(associateButton()));
  expect(screen.queryByRole("heading", PANEL_TITLE)).toBeNull();
}

beforeEach(() => {
  for (const mock of [
    getCustomerLink,
    getCustomer,
    listCustomers,
    assignCustomer,
    unassignCustomer,
  ]) {
    mock.mockReset();
  }
  getCustomerLink.mockResolvedValue(link(null));
  listCustomers.mockResolvedValue({ customers: [customer(ana, "Ana")] });
  getCustomer.mockResolvedValue(customer(ana, "Ana"));
});

afterEach(cleanup);

describe("the customer of a sale just confirmed", () => {
  it("reads nothing about customers before the button is touched", () => {
    renderConfirmed();
    expect(associateButton().getAttribute("aria-expanded")).toBeNull();
    expect(getCustomerLink).not.toHaveBeenCalled();
    expect(listCustomers).not.toHaveBeenCalled();
    expect(getCustomer).not.toHaveBeenCalled();
  });

  it("opens the dialog on the first touch, saying it reads the customers", async () => {
    getCustomerLink.mockImplementation(never);
    listCustomers.mockImplementation(never);
    renderConfirmed();
    const dialog = await tapAssociate();
    expect(within(dialog).getByText(LOADING)).toBeTruthy();
    expect(screen.queryByText("Ocultar cliente")).toBeNull();
  });

  it("keeps saying it reads until the sale's link arrives too, and sends nothing before that", async () => {
    const read = deferred<SaleCustomerLinkReadModel>();
    getCustomerLink.mockReturnValue(read.promise);
    renderConfirmed();
    const dialog = await tapAssociate();
    await waitFor(() => expect(listCustomers).toHaveBeenCalledTimes(1));
    expect(within(dialog).getByText(LOADING)).toBeTruthy();
    const send = within(dialog).getByRole("button", ASSOCIATE);
    expect(send.getAttribute("aria-disabled")).toBe("true");
    const reason = send.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(reason)?.textContent).toBe(
      "Escolha um cliente ativo."
    );
    await submit(dialog);
    expect(assignCustomer).not.toHaveBeenCalled();
    read.resolve(link(null));
    expect(await within(dialog).findByRole("combobox", FIELD)).toBeTruthy();
  });

  it.each([
    [
      "Cancelar",
      (dialog: HTMLElement) =>
        userEvent.click(
          within(dialog).getByRole("button", { name: "Cancelar" })
        ),
    ],
    [
      "Fechar",
      (dialog: HTMLElement) =>
        userEvent.click(within(dialog).getByRole("button", { name: "Fechar" })),
    ],
    ["Esc", () => userEvent.keyboard("{Escape}")],
  ])(
    "comes back to the button, with the focus on it, after %s, and opens again",
    async (_way, close) => {
      renderConfirmed();
      const dialog = await tapAssociate();
      await within(dialog).findByRole("combobox", FIELD);
      await close(dialog);
      await expectClosedOnTheButton();
      const again = await tapAssociate();
      expect(await within(again).findByRole("combobox", FIELD)).toBeTruthy();
    }
  );

  it("shows the customer with Trocar and Remover once saved, with the focus on Trocar", async () => {
    assignCustomer.mockResolvedValue({ changed: true, link: link(ana) });
    renderConfirmed();
    const dialog = await tapAssociate();
    await pickAna(dialog);
    await submit(dialog);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("heading", PANEL_TITLE)).toBeTruthy();
    expect(await screen.findByText("Ana")).toBeTruthy();
    expect(screen.getByRole("button", REMOVE)).toBeTruthy();
    expect(screen.queryByRole("button", ASSOCIATE)).toBeNull();
    expect(screen.queryByText("Ocultar cliente")).toBeNull();
    expect(screen.getByText("Cliente associado à venda.")).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", SWITCH))
    );
    expect(assignCustomer).toHaveBeenCalledTimes(1);
  });

  it("says the result in a region that was on the page before the save", async () => {
    assignCustomer.mockResolvedValue({ changed: true, link: link(ana) });
    renderConfirmed();
    const dialog = await tapAssociate();
    await pickAna(dialog);
    const before = document.querySelector(
      '[aria-live="polite"][role="status"]'
    );
    expect(before).not.toBeNull();
    await submit(dialog);
    await waitFor(() =>
      expect(before?.textContent).toBe("Cliente associado à venda.")
    );
  });

  it("keeps the card of the customer after removing it", async () => {
    assignCustomer.mockResolvedValue({ changed: true, link: link(ana) });
    unassignCustomer.mockResolvedValue({ changed: true, link: link(null, 2) });
    renderConfirmed();
    const dialog = await tapAssociate();
    await pickAna(dialog);
    await submit(dialog);
    await userEvent.click(await screen.findByRole("button", REMOVE));
    const question = await screen.findByRole("dialog");
    await userEvent.click(within(question).getByRole("button", REMOVE));
    expect(await screen.findByText("Cliente removido da venda.")).toBeTruthy();
    expect(screen.getByRole("heading", PANEL_TITLE)).toBeTruthy();
    expect(associateButton()).toBeTruthy();
  });

  it("closes the choice and shows who it is when the sale already has a customer", async () => {
    getCustomerLink.mockResolvedValue(link(ana));
    renderConfirmed();
    await userEvent.click(associateButton());
    expect(await screen.findByRole("button", SWITCH)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(assignCustomer).not.toHaveBeenCalled();
  });

  it("says in the dialog that the sale's link could not be read, and reads it again", async () => {
    getCustomerLink.mockRejectedValueOnce({ code: "BAD_REQUEST" });
    renderConfirmed();
    const dialog = await tapAssociate();
    const retry = await within(dialog).findByRole("button", RETRY);
    expect(dialog.textContent).toContain("o cliente da venda");
    await userEvent.click(retry);
    expect(await within(dialog).findByRole("combobox", FIELD)).toBeTruthy();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(getCustomerLink).toHaveBeenCalledTimes(2);
  });

  it("reads the link again when the dialog is reopened after a read that failed", async () => {
    getCustomerLink.mockRejectedValueOnce({ code: "BAD_REQUEST" });
    renderConfirmed();
    const dialog = await tapAssociate();
    await within(dialog).findByRole("button", RETRY);
    await userEvent.keyboard("{Escape}");
    await expectClosedOnTheButton();
    const again = await tapAssociate();
    expect(await within(again).findByRole("combobox", FIELD)).toBeTruthy();
    expect(getCustomerLink).toHaveBeenCalledTimes(2);
  });

  it("says in the dialog that the list could not be read, and reads it again", async () => {
    listCustomers.mockRejectedValueOnce({ code: "BAD_REQUEST" });
    renderConfirmed();
    const dialog = await tapAssociate();
    await userEvent.click(await within(dialog).findByRole("button", RETRY));
    expect(await within(dialog).findByRole("combobox", FIELD)).toBeTruthy();
    expect(getCustomerLink).toHaveBeenCalledTimes(1);
  });

  it("keeps the way to the dialog when saving fails and the link cannot be read again", async () => {
    assignCustomer
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ changed: true, link: link(ana) });
    getCustomerLink
      .mockResolvedValueOnce(link(null))
      .mockRejectedValueOnce({ code: "BAD_REQUEST" });
    renderConfirmed();
    const dialog = await tapAssociate();
    await pickAna(dialog);
    await submit(dialog);
    const retry = await within(dialog).findByRole("button", RETRY);
    expect(dialog.textContent).toContain("Não foi possível concluir agora.");
    await userEvent.click(retry);
    await within(dialog).findByRole("combobox", FIELD);
    await submit(dialog);
    expect(await screen.findByRole("button", SWITCH)).toBeTruthy();
    expect(assignCustomer).toHaveBeenCalledTimes(2);
  });

  it("shows the customer and what happened when the answer of a save that took effect was lost", async () => {
    assignCustomer.mockRejectedValueOnce(new Error("offline"));
    getCustomerLink
      .mockResolvedValueOnce(link(null))
      .mockResolvedValue(link(ana));
    renderConfirmed();
    const dialog = await tapAssociate();
    await pickAna(dialog);
    await submit(dialog);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("button", SWITCH)).toBeTruthy();
    expect(screen.queryByRole("button", ASSOCIATE)).toBeNull();
    expect(screen.getByText(UNCERTAIN)).toBeTruthy();
  });

  it("comes back to the button after a save that failed, and opens again", async () => {
    assignCustomer.mockRejectedValueOnce(new Error("offline"));
    renderConfirmed();
    const dialog = await tapAssociate();
    await pickAna(dialog);
    await submit(dialog);
    await within(dialog).findByText(UNCERTAIN);
    await userEvent.keyboard("{Escape}");
    await expectClosedOnTheButton();
    const again = await tapAssociate();
    expect(await within(again).findByRole("combobox", FIELD)).toBeTruthy();
  });
});
