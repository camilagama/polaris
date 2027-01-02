// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
} from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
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
      reassignCustomer: (input: unknown) => reassignCustomer(input),
      unassignCustomer: (input: unknown) => unassignCustomer(input),
    },
  },
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  CustomerDialogs,
  SaleCustomerPanel,
  useSaleCustomerLink,
} from "./sale-customer-panel";

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ana = "a0000000-0000-4000-8000-000000000001";
const bruno = "b0000000-0000-4000-8000-000000000002";
const ASSOCIATE = "Associar cliente";
const SWITCH = "Trocar cliente";
const REMOVE = "Remover cliente";
const KEEP = "Manter cliente";
const CHOOSE_PLACEHOLDER = "Nome, telefone ou e-mail";
const REMOVE_QUESTION = "Remover o cliente desta venda?";
const CUSTOMER_FIELD = { name: "Cliente" };
const ASSIGNED_MESSAGE = "Cliente associado à venda.";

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

function link(customerId: string | null): SaleCustomerLinkReadModel {
  return {
    current: { customerId, version: customerId === null ? 0 : 1 },
    history:
      customerId === null
        ? []
        : [
            {
              action: "assign",
              createdAt: "2026-05-01T12:00:00.000Z",
              customerId,
              version: 1,
            },
          ],
    saleId,
  };
}

function organization(children: React.ReactNode) {
  return (
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      {children}
    </StaticOrganizationProvider>
  );
}

function renderPanel() {
  return render(
    organization(
      <SaleCustomerPanel
        headingLevel={2}
        organizationId={organizationId}
        saleId={saleId}
      />
    )
  );
}

function SavedHarness({ onSaved }: { onSaved: (message: string) => void }) {
  const customerLink = useSaleCustomerLink({ onSaved, organizationId, saleId });
  return (
    <>
      {customerLink.chooseAction ? (
        <button onClick={customerLink.openChoice} type="button">
          {customerLink.chooseAction.label}
        </button>
      ) : null}
      <CustomerDialogs link={customerLink} />
    </>
  );
}

function renderHarness(onSaved: (message: string) => void) {
  return render(organization(<SavedHarness onSaved={onSaved} />));
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

function savedChange(customerId: string | null) {
  return { changed: true, link: link(customerId) };
}

async function openChoice(name: string) {
  await userEvent.click(await screen.findByRole("button", { name }));
  return await screen.findByRole("dialog");
}

async function pick(dialog: HTMLElement, name: string) {
  await userEvent.click(
    await within(dialog).findByRole("combobox", CUSTOMER_FIELD)
  );
  await userEvent.click(
    await screen.findByRole("option", { name: new RegExp(`^${name} `) })
  );
}

async function waitForNoDialog() {
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

beforeEach(() => {
  for (const mock of [
    getCustomerLink,
    getCustomer,
    assignCustomer,
    reassignCustomer,
    unassignCustomer,
    listCustomers,
  ]) {
    mock.mockReset();
  }
  listCustomers.mockResolvedValue({
    customers: [customer(ana, "Ana"), customer(bruno, "Bruno")],
  });
  getCustomer.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(customer(id, id === ana ? "Ana" : "Bruno"))
  );
});

afterEach(cleanup);

describe("the dialogs of the customer of a sale", () => {
  it("associates the picked customer once, closes the dialog and says the result", async () => {
    getCustomerLink.mockResolvedValue(link(null));
    assignCustomer.mockResolvedValue(savedChange(ana));
    const onSaved = vi.fn();
    renderHarness(onSaved);
    const dialog = await openChoice(ASSOCIATE);
    await pick(dialog, "Ana");
    await userEvent.click(
      within(dialog).getByRole("button", { name: ASSOCIATE })
    );
    await waitForNoDialog();
    expect(assignCustomer).toHaveBeenCalledTimes(1);
    expect(assignCustomer).toHaveBeenCalledWith({
      customerId: ana,
      expectedVersion: 0,
      organizationId,
      saleId,
    });
    expect(reassignCustomer).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledWith(ASSIGNED_MESSAGE);
  });

  it("sends nothing and says no error while no customer is picked, on click or on Enter", async () => {
    getCustomerLink.mockResolvedValue(link(null));
    renderPanel();
    const dialog = await openChoice(ASSOCIATE);
    await within(dialog).findByRole("combobox", CUSTOMER_FIELD);
    const submit = within(dialog).getByRole("button", { name: ASSOCIATE });
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(submit);
    submit.focus();
    await userEvent.keyboard("{Enter}");
    expect(assignCustomer).not.toHaveBeenCalled();
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect(screen.getByRole("dialog")).toBe(dialog);
  });

  it("Cancelar joga a escolha fora; o Esc a guarda para a próxima abertura", async () => {
    getCustomerLink.mockResolvedValue(link(null));
    renderPanel();
    let dialog = await openChoice(ASSOCIATE);
    await pick(dialog, "Ana");
    await userEvent.keyboard("{Escape}");
    await waitForNoDialog();
    dialog = await openChoice(ASSOCIATE);
    expect(
      within(dialog).getByRole<HTMLInputElement>("combobox", CUSTOMER_FIELD)
        .value
    ).toBe("Ana");

    await userEvent.click(
      within(dialog).getByRole("button", { name: "Cancelar" })
    );
    await waitForNoDialog();
    dialog = await openChoice(ASSOCIATE);
    const select = within(dialog).getByRole<HTMLInputElement>(
      "combobox",
      CUSTOMER_FIELD
    );
    const described = select.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe(
      CHOOSE_PLACEHOLDER
    );
    expect(select.value).toBe("");
  });

  it("changes the customer with reassign and never with assign", async () => {
    getCustomerLink.mockResolvedValue(link(ana));
    reassignCustomer.mockResolvedValue(savedChange(bruno));
    renderPanel();
    const dialog = await openChoice(SWITCH);
    expect(within(dialog).getByRole("heading", { name: SWITCH })).toBeTruthy();
    await pick(dialog, "Bruno");
    await userEvent.click(within(dialog).getByRole("button", { name: SWITCH }));
    await waitForNoDialog();
    expect(reassignCustomer).toHaveBeenCalledTimes(1);
    expect(reassignCustomer).toHaveBeenCalledWith({
      customerId: bruno,
      expectedVersion: 1,
      organizationId,
      saleId,
    });
    expect(assignCustomer).not.toHaveBeenCalled();
  });

  it("asks before removing: Manter cliente sends nothing and only Remover cliente removes, once", async () => {
    getCustomerLink.mockResolvedValue(link(ana));
    unassignCustomer.mockResolvedValue(savedChange(null));
    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: REMOVE }));
    let question = await screen.findByRole("dialog");
    expect(within(question).getByText(REMOVE_QUESTION)).toBeTruthy();
    expect(unassignCustomer).not.toHaveBeenCalled();

    await userEvent.click(within(question).getByRole("button", { name: KEEP }));
    await waitForNoDialog();
    expect(unassignCustomer).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: REMOVE }));
    question = await screen.findByRole("dialog");
    expect(unassignCustomer).not.toHaveBeenCalled();
    await userEvent.click(
      within(question).getByRole("button", { name: REMOVE })
    );
    await screen.findByRole("button", { name: ASSOCIATE });
    expect(unassignCustomer).toHaveBeenCalledTimes(1);
    expect(unassignCustomer).toHaveBeenCalledWith({
      expectedVersion: 1,
      organizationId,
      saleId,
    });
  });

  it("does not send a second time while the first send is in flight, and closes when it ends", async () => {
    getCustomerLink.mockResolvedValue(link(null));
    const first = deferred<ReturnType<typeof savedChange>>();
    assignCustomer.mockReturnValue(first.promise);
    renderPanel();
    const dialog = await openChoice(ASSOCIATE);
    await pick(dialog, "Ana");
    const form = dialog.querySelector("form");
    if (form === null) {
      throw new Error("the dialog has no form");
    }
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Salvando…" })
    );
    expect(assignCustomer).toHaveBeenCalledTimes(1);
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBe(dialog);

    await act(async () => {
      first.resolve(savedChange(ana));
      await first.promise;
    });
    await waitForNoDialog();
    expect(assignCustomer).toHaveBeenCalledTimes(1);
  });
});
