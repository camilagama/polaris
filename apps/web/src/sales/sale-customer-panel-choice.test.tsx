// @vitest-environment happy-dom
import type {
  CustomerReadModel,
  SaleCustomerLinkReadModel,
} from "@polaris/contracts";
import {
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
const listCustomers = vi.fn();
const findPossibleDuplicates = vi.fn();
const createCustomer = vi.fn();

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      create: (input: unknown) => createCustomer(input),
      findPossibleDuplicates: (input: unknown) => findPossibleDuplicates(input),
      get: (input: unknown) => getCustomer(input),
      list: (input: unknown) => listCustomers(input),
    },
    sale: {
      assignCustomer: (input: unknown) => assignCustomer(input),
      getCustomerLink: (input: unknown) => getCustomerLink(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { hasUnsentWork } from "../lib/unsent-work";
import { SaleCustomerPanel } from "./sale-customer-panel";

vi.setConfig({ testTimeout: 20_000 });

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ana = "a0000000-0000-4000-8000-000000000001";
const bruno = "b0000000-0000-4000-8000-000000000002";
const zeca = "c0000000-0000-4000-8000-000000000003";
const ASSOCIATE = { name: "Associar cliente" };
const CANCEL = { name: "Cancelar" };
const NEW = { name: "Novo cliente" };
const FIELD = { name: "Cliente" };
const PLACEHOLDER = "Nome, telefone ou e-mail";
const PICK_ACTIVE = "Escolha um cliente ativo.";
const ANA_OPTION = /^Ana /;
const BRUNO_OPTION = /^Bruno /;
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const REGISTERED = /cadastrado\./;
const ARCHIVED = /foi arquivado/;
const STATE_CHANGED = /ela já tem cliente/;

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

const ANA = customer(ana, "Ana");
const BRUNO = customer(bruno, "Bruno");
const ZECA = customer(zeca, "Zeca");

function link(customerId: string | null): SaleCustomerLinkReadModel {
  return {
    current: { customerId, version: customerId === null ? 0 : 1 },
    history: [],
    saleId,
  };
}

const refusal = (reason: string) =>
  Object.assign(new Error(reason), { code: "CONFLICT", data: { reason } });

async function openPanel() {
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
  return await openChoice();
}

async function openChoice() {
  await userEvent.click(await screen.findByRole("button", ASSOCIATE));
  const dialog = await screen.findByRole("dialog", ASSOCIATE);
  await within(dialog).findByRole("combobox", FIELD);
  return dialog;
}

const field = (dialog: HTMLElement) =>
  within(dialog).getByRole<HTMLInputElement>("combobox", FIELD);

const send = (dialog: HTMLElement) =>
  within(dialog).getByRole("button", ASSOCIATE);

const closed = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function pick(dialog: HTMLElement, option: RegExp) {
  await userEvent.click(field(dialog));
  await userEvent.click(await screen.findByRole("option", { name: option }));
}

/** What the native "x" of a search field does: it empties it and says `input`, with no `inputType`. */
function clearWithTheX(input: HTMLInputElement) {
  fireEvent.input(input, { target: { value: "" } });
}

/** The "Novo cliente" inside the list of a search with no match, reached by Tab from the field. */
async function tabToNewCustomerInTheList(dialog: HTMLElement) {
  await userEvent.type(field(dialog), "Zeca");
  const sentence = await screen.findByText("Nenhum cliente com “Zeca”.");
  const list = sentence.closest<HTMLElement>('[data-slot="combobox-content"]');
  if (!list) {
    throw new Error("the sentence is not in the list of suggestions");
  }
  const inList = within(list).getByRole("button", NEW);
  const search = document.activeElement;
  await userEvent.tab();
  expect(document.activeElement).toBe(inList);
  return { inList, search };
}

async function registerZeca(dialog: HTMLElement) {
  await userEvent.type(field(dialog), "Zeca");
  await userEvent.keyboard("{Escape}");
  await userEvent.click(within(dialog).getByRole("button", NEW));
  const form = await screen.findByRole("dialog", NEW);
  await userEvent.type(within(form).getByLabelText(PHONE_LABEL), "11900001234");
  await userEvent.click(
    within(form).getByRole("button", { name: "Cadastrar cliente" })
  );
  await waitFor(() => expect(screen.queryByRole("dialog", NEW)).toBeNull());
  await waitFor(() => expect(field(dialog).value).toBe("Zeca"));
}

beforeEach(() => {
  for (const mock of [
    getCustomerLink,
    getCustomer,
    assignCustomer,
    listCustomers,
    findPossibleDuplicates,
    createCustomer,
  ]) {
    mock.mockReset();
  }
  getCustomerLink.mockResolvedValue(link(null));
  getCustomer.mockResolvedValue(ANA);
  listCustomers.mockResolvedValue({ customers: [ANA, BRUNO] });
  findPossibleDuplicates.mockResolvedValue({ matches: [] });
  createCustomer.mockResolvedValue(ZECA);
});

afterEach(cleanup);

describe("o 'x' que limpa o campo do cliente", () => {
  it("desfaz a escolha: o campo esvazia, o envio desliga e nada é associado", async () => {
    const dialog = await openPanel();
    await pick(dialog, ANA_OPTION);
    expect(send(dialog).getAttribute("aria-disabled")).toBeNull();
    clearWithTheX(field(dialog));
    await waitFor(() => expect(field(dialog).value).toBe(""));
    expect(send(dialog).getAttribute("aria-disabled")).toBe("true");
    expect(within(dialog).getByText(PICK_ACTIVE)).toBeTruthy();
    expect(within(dialog).queryByText("(11) 98888-7777")).toBeNull();
    await userEvent.click(send(dialog));
    expect(assignCustomer).not.toHaveBeenCalled();
  });
});

describe("a escolha do cliente", () => {
  it("o cliente arquivado que sai da escolha não traz a busca antiga de volta", async () => {
    listCustomers
      .mockResolvedValueOnce({ customers: [ANA, BRUNO] })
      .mockResolvedValue({ customers: [ANA] });
    assignCustomer.mockRejectedValue(refusal("sale_customer_archived"));
    const dialog = await openPanel();
    await userEvent.type(field(dialog), "bru");
    await userEvent.click(
      await screen.findByRole("option", { name: BRUNO_OPTION })
    );
    await userEvent.click(send(dialog));
    await within(dialog).findByText(ARCHIVED);
    expect(field(dialog).value).toBe("");
    expect(field(dialog).placeholder).toBe(PLACEHOLDER);
  });

  it("escolhido e não enviado, conta como trabalho a não perder", async () => {
    const dialog = await openPanel();
    expect(hasUnsentWork()).toBe(false);
    await pick(dialog, ANA_OPTION);
    expect(hasUnsentWork()).toBe(true);
    await userEvent.click(within(dialog).getByRole("button", CANCEL));
    await closed();
    await waitFor(() => expect(hasUnsentWork()).toBe(false));
  });

  it("um Cancelar anterior não faz o Esc seguinte jogar a escolha fora", async () => {
    let dialog = await openPanel();
    await userEvent.click(within(dialog).getByRole("button", CANCEL));
    await closed();
    dialog = await openChoice();
    await pick(dialog, ANA_OPTION);
    await userEvent.keyboard("{Escape}");
    await closed();
    dialog = await openChoice();
    expect(field(dialog).value).toBe("Ana");
  });

  it("na recusa porque a venda já tem cliente, o diálogo fica aberto com o motivo", async () => {
    getCustomerLink
      .mockResolvedValueOnce(link(null))
      .mockResolvedValue(link(bruno));
    assignCustomer.mockRejectedValue(
      refusal("sale_customer_link_state_conflict")
    );
    const dialog = await openPanel();
    await pick(dialog, ANA_OPTION);
    await userEvent.click(send(dialog));
    expect(await within(dialog).findByText(STATE_CHANGED)).toBeTruthy();
    expect(screen.getByRole("dialog")).toBe(dialog);
  });
});

describe("o cliente cadastrado dentro da escolha", () => {
  it("o aviso do cadastro sai quando a escolha é enviada, e fica só o motivo da falha", async () => {
    assignCustomer.mockRejectedValue(new Error("offline"));
    const dialog = await openPanel();
    await registerZeca(dialog);
    expect(within(dialog).getByText(REGISTERED)).toBeTruthy();
    await userEvent.click(send(dialog));
    await within(dialog).findByRole("alert");
    expect(within(dialog).queryByText(REGISTERED)).toBeNull();
  });

  it("um novo 'Novo cliente' não nasce com a busca que já virou cliente", async () => {
    const dialog = await openPanel();
    await registerZeca(dialog);
    await userEvent.click(within(dialog).getByRole("button", NEW));
    const form = await screen.findByRole("dialog", NEW);
    expect(
      within(form).getByLabelText<HTMLInputElement>(NAME_LABEL).value
    ).toBe("");
  });
});

describe("o teclado na busca do cliente sem resultado", () => {
  it("Shift+Tab no campo volta na página, sem passar pelo 'Novo cliente' da lista", async () => {
    const dialog = await openPanel();
    await userEvent.type(field(dialog), "Zeca");
    await screen.findByText("Nenhum cliente com “Zeca”.");
    const search = document.activeElement;
    await userEvent.tab({ shift: true });
    expect(document.activeElement).not.toBe(search);
    expect(document.activeElement?.textContent).not.toBe("Novo cliente");
  });

  it("do 'Novo cliente' da lista, Esc volta ao campo sem fechar o diálogo", async () => {
    const dialog = await openPanel();
    const { search } = await tabToNewCustomerInTheList(dialog);
    await userEvent.keyboard("{Escape}");
    expect(document.activeElement).toBe(search);
    expect(screen.getByRole("dialog", ASSOCIATE)).toBe(dialog);
  });
});
