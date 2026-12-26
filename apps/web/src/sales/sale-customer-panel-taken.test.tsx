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
const LOADING = "Carregando cliente…";
const RETRY = { name: "Tentar novamente" };
const READ_FAILED = /Não foi possível carregar o cliente da venda/;
const REFUSAL = /Outra pessoa alterou o cliente desta venda\./;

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

function conflict() {
  return Object.assign(new Error("conflito"), {
    code: "CONFLICT",
    data: { reason: "sale_customer_link_version_conflict" },
  });
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function panel(afterSale = false) {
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
        afterSale={afterSale}
        headingLevel={2}
        organizationId={organizationId}
        saleId={saleId}
      />
    </StaticOrganizationProvider>
  );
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

const field = (dialog: HTMLElement) =>
  within(dialog).getByRole<HTMLInputElement>("combobox", CUSTOMER_FIELD);

const submitButton = (dialog: HTMLElement, name: string) =>
  within(dialog).getByRole("button", { name });

const title = (dialog: HTMLElement) =>
  within(dialog).getByRole("heading").textContent;

/** The text of the "Cliente atual" line of the dialog, or null when the dialog has no such line. */
function currentLine(dialog: HTMLElement): string | null {
  const prefix = within(dialog).queryByText(CURRENT_PREFIX);
  return prefix?.parentElement?.textContent ?? null;
}

async function send(dialog: HTMLElement, name: string) {
  await userEvent.click(submitButton(dialog, name));
}

/** "Associar cliente" with Ana picked, refused: the sale read again has `after`. */
async function refusedAssign(after: string) {
  getCustomerLink
    .mockResolvedValueOnce(link(null, 0))
    .mockResolvedValue(link(after, 1));
  assignCustomer.mockRejectedValueOnce(conflict());
  panel();
  const dialog = await openChoice(ASSOCIATE);
  await pick(dialog, "Ana");
  await send(dialog, ASSOCIATE);
  await within(dialog).findByRole("alert");
  return dialog;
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

describe("Associar cliente recusado porque outra pessoa já pôs um", () => {
  it("passa a dizer Trocar cliente, nomeia o atual, guarda a escolha e só então troca", async () => {
    const dialog = await refusedAssign(bruno);

    expect(title(dialog)).toBe(SWITCH);
    await waitFor(() =>
      expect(currentLine(dialog)).toBe(`${CURRENT_PREFIX} Bruno`)
    );
    expect(field(dialog).value).toBe("Ana");
    const submit = submitButton(dialog, SWITCH);
    expect(submit.getAttribute("aria-disabled")).toBeNull();
    // whoever does not see the line hears the name with the button
    const described = submit.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe(
      `${CURRENT_PREFIX} Bruno`
    );
    expect(document.activeElement).toBe(submit);
    expect(within(dialog).getAllByRole("alert")).toHaveLength(1);
    expect(within(dialog).getByRole("alert").textContent).toMatch(REFUSAL);
    // the line sits above the field
    const line = within(dialog).getByText(CURRENT_PREFIX);
    expect(line.compareDocumentPosition(field(dialog))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(reassignCustomer).not.toHaveBeenCalled();

    reassignCustomer.mockResolvedValue({ changed: true, link: link(ana, 2) });
    await userEvent.click(submit);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(assignCustomer).toHaveBeenCalledTimes(1);
    expect(reassignCustomer).toHaveBeenCalledTimes(1);
    expect(reassignCustomer).toHaveBeenCalledWith({
      customerId: ana,
      expectedVersion: 1,
      organizationId,
      saleId,
    });
  });

  it("não envia enquanto o nome do atual é lido", async () => {
    // registered after the list was read: only `customer.get` names them
    listCustomers.mockResolvedValue({ customers: [customer(ana)] });
    const name = deferred<CustomerReadModel>();
    getCustomer.mockReturnValue(name.promise);
    const dialog = await refusedAssign(bruno);

    expect(title(dialog)).toBe(SWITCH);
    expect(currentLine(dialog)).toBe(`${CURRENT_PREFIX} ${LOADING}`);
    const submit = submitButton(dialog, SWITCH);
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    const described = submit.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toContain(LOADING);
    await userEvent.click(submit);
    await userEvent.keyboard("{Enter}");
    expect(reassignCustomer).not.toHaveBeenCalled();

    await act(async () => {
      name.resolve(customer(bruno));
      await name.promise;
    });
    expect(currentLine(dialog)).toBe(`${CURRENT_PREFIX} Bruno`);
    expect(submit.getAttribute("aria-disabled")).toBeNull();
    reassignCustomer.mockResolvedValue({ changed: true, link: link(ana, 2) });
    await userEvent.click(submit);
    expect(reassignCustomer).toHaveBeenCalledTimes(1);
  });

  it("com a leitura do nome falha, diz a frase, tenta de novo e não envia sem o nome", async () => {
    listCustomers.mockResolvedValue({ customers: [customer(ana)] });
    getCustomer.mockRejectedValue(new Error("sem rede"));
    const dialog = await refusedAssign(bruno);

    await waitFor(() => expect(currentLine(dialog)).toMatch(READ_FAILED));
    const submit = submitButton(dialog, SWITCH);
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(submit);
    expect(reassignCustomer).not.toHaveBeenCalled();

    const name = deferred<CustomerReadModel>();
    getCustomer.mockReturnValue(name.promise);
    await userEvent.click(within(dialog).getByRole("button", RETRY));
    // the button left with the touch: the focus stays on the line, inside the dialog
    expect(document.activeElement?.textContent).toBe(LOADING);
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(reassignCustomer).not.toHaveBeenCalled();
    await act(async () => {
      name.resolve(customer(bruno));
      await name.promise;
    });
    expect(currentLine(dialog)).toBe(`${CURRENT_PREFIX} Bruno`);
    expect(within(dialog).queryByRole("button", RETRY)).toBeNull();
    expect(submit.getAttribute("aria-disabled")).toBeNull();
  });

  it("quando o atual é o próprio escolhido, a escolha sai e nada é enviado", async () => {
    const dialog = await refusedAssign(ana);

    expect(title(dialog)).toBe(SWITCH);
    await waitFor(() =>
      expect(currentLine(dialog)).toBe(`${CURRENT_PREFIX} Ana`)
    );
    expect(field(dialog).value).toBe("");
    const submit = submitButton(dialog, SWITCH);
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(submit);
    expect(reassignCustomer).not.toHaveBeenCalled();
    expect(assignCustomer).toHaveBeenCalledTimes(1);
  });

  it("volta a Associar, sem a linha, se o cliente é removido antes do segundo envio", async () => {
    getCustomerLink
      .mockResolvedValueOnce(link(null, 0))
      .mockResolvedValueOnce(link(bruno, 1))
      .mockResolvedValue(link(null, 2));
    assignCustomer.mockRejectedValueOnce(conflict());
    reassignCustomer.mockRejectedValueOnce(conflict());
    panel();
    const dialog = await openChoice(ASSOCIATE);
    await pick(dialog, "Ana");
    await send(dialog, ASSOCIATE);
    await within(dialog).findByText(CURRENT_PREFIX);

    await send(dialog, SWITCH);
    await waitFor(() => expect(title(dialog)).toBe(ASSOCIATE));
    expect(currentLine(dialog)).toBeNull();
    expect(submitButton(dialog, ASSOCIATE)).toBeTruthy();
    expect(field(dialog).value).toBe("Ana");
  });

  it("a linha não volta quando o diálogo é aberto de novo por Trocar cliente", async () => {
    const dialog = await refusedAssign(bruno);
    await within(dialog).findByText(CURRENT_PREFIX);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const again = await openChoice(SWITCH);
    await within(again).findByRole("combobox", CUSTOMER_FIELD);
    expect(title(again)).toBe(SWITCH);
    expect(currentLine(again)).toBeNull();
  });
});

describe("Trocar cliente aberto pelo botão da venda", () => {
  it("recusado porque o cliente mudou, fica sem a linha Cliente atual", async () => {
    getCustomerLink
      .mockResolvedValueOnce(link(bruno, 1))
      .mockResolvedValue(link(carla, 2));
    reassignCustomer.mockRejectedValueOnce(conflict());
    panel();
    const dialog = await openChoice(SWITCH);
    await pick(dialog, "Ana");
    await send(dialog, SWITCH);
    await within(dialog).findByRole("alert");

    expect(title(dialog)).toBe(SWITCH);
    expect(currentLine(dialog)).toBeNull();
    expect(submitButton(dialog, SWITCH)).toBeTruthy();
  });

  it("recusado porque o cliente foi removido, passa a Associar e associa", async () => {
    getCustomerLink
      .mockResolvedValueOnce(link(bruno, 1))
      .mockResolvedValue(link(null, 2));
    reassignCustomer.mockRejectedValueOnce(conflict());
    panel();
    const dialog = await openChoice(SWITCH);
    await pick(dialog, "Ana");
    await send(dialog, SWITCH);
    await within(dialog).findByRole("alert");

    expect(title(dialog)).toBe(ASSOCIATE);
    expect(currentLine(dialog)).toBeNull();
    assignCustomer.mockResolvedValue({ changed: true, link: link(ana, 3) });
    await send(dialog, ASSOCIATE);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(assignCustomer).toHaveBeenCalledWith({
      customerId: ana,
      expectedVersion: 2,
      organizationId,
      saleId,
    });
    expect(reassignCustomer).toHaveBeenCalledTimes(1);
  });

  it("removido e posto de novo por outra pessoa, nomeia o novo antes de trocar", async () => {
    getCustomerLink
      .mockResolvedValueOnce(link(bruno, 1))
      .mockResolvedValueOnce(link(null, 2))
      .mockResolvedValue(link(carla, 3));
    reassignCustomer.mockRejectedValueOnce(conflict());
    assignCustomer.mockRejectedValueOnce(conflict());
    panel();
    const dialog = await openChoice(SWITCH);
    await pick(dialog, "Ana");
    await send(dialog, SWITCH);
    await within(dialog).findByRole("alert");

    await send(dialog, ASSOCIATE);
    await waitFor(() =>
      expect(currentLine(dialog)).toBe(`${CURRENT_PREFIX} Carla`)
    );
    expect(title(dialog)).toBe(SWITCH);
    expect(reassignCustomer).toHaveBeenCalledTimes(1);
    expect(assignCustomer).toHaveBeenCalledTimes(1);
  });
});

describe("venda recém-confirmada", () => {
  it("fecha o diálogo sozinho quando a venda já tem cliente, sem trocar nada", async () => {
    getCustomerLink
      .mockResolvedValueOnce(link(null, 0))
      .mockResolvedValue(link(bruno, 1));
    assignCustomer.mockRejectedValueOnce(conflict());
    panel(true);
    const dialog = await screen.findByRole("dialog");
    await pick(dialog, "Ana");
    await send(dialog, ASSOCIATE);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("alert").textContent).toMatch(REFUSAL);
    expect(screen.getByRole("button", { name: SWITCH })).toBeTruthy();
    expect(reassignCustomer).not.toHaveBeenCalled();
  });
});
