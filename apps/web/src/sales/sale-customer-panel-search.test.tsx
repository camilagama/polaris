// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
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
const PLACEHOLDER = "Nome, telefone ou e-mail";
const PICK_ACTIVE = "Escolha um cliente ativo.";

const joao = "a0000000-0000-4000-8000-000000000001";
const maria = "b0000000-0000-4000-8000-000000000002";
const otherMaria = "c0000000-0000-4000-8000-000000000003";
const old = "d0000000-0000-4000-8000-000000000004";

function customer(
  id: string,
  name: string,
  contact: { email?: string; phone?: string },
  status: "active" | "archived" = "active"
): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: status === "archived" ? "2026-02-01T00:00:00.000Z" : null,
    createdAt: "2026-01-01T00:00:00.000Z",
    email: contact.email ?? null,
    id,
    name,
    notes: null,
    organizationId,
    phone: contact.phone ?? null,
    status,
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

const CUSTOMERS = [
  customer(maria, "Maria Souza", { phone: "11988887777" }),
  customer(joao, "João Lima", { phone: "11900001234" }),
  customer(otherMaria, "Maria Souza", { email: "maria.souza@atelie.com" }),
  customer(old, "Antigo Cliente", { phone: "11955554444" }, "archived"),
];

const JOAO_OPTION = "João Lima (11) 90000-1234";
const MARIA_PHONE_OPTION = "Maria Souza (11) 98888-7777";
const MARIA_EMAIL_OPTION = "Maria Souza maria.souza@atelie.com";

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

const submitButton = (dialog: HTMLElement, name = ASSOCIATE) =>
  within(dialog).getByRole("button", { name });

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
  getCustomerLink.mockResolvedValue(link(null));
  getCustomer.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(CUSTOMERS.find((entry) => entry.id === id))
  );
  assignCustomer.mockResolvedValue({ changed: true, link: link(joao) });
  listCustomers.mockResolvedValue({ customers: CUSTOMERS });
});

afterEach(cleanup);

describe("a busca do cliente da venda", () => {
  it("o campo vazio pede nome, telefone ou e-mail, e um toque mostra os ativos por nome", async () => {
    const { field } = await openChoice();
    const described = field.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe(PLACEHOLDER);
    expect(field.value).toBe("");
    await userEvent.click(field);
    await screen.findByRole("option", { name: JOAO_OPTION });
    expect(optionNames()).toEqual([
      JOAO_OPTION,
      MARIA_PHONE_OPTION,
      MARIA_EMAIL_OPTION,
    ]);
  });

  it("acha sem acento, pelos 4 últimos números do telefone e por parte do e-mail, sem ler de novo", async () => {
    const { field } = await openChoice();
    await search(field, "joao");
    await waitFor(() => expect(optionNames()).toEqual([JOAO_OPTION]));
    await search(field, "1234");
    await waitFor(() => expect(optionNames()).toEqual([JOAO_OPTION]));
    await search(field, "ATELIE");
    await waitFor(() => expect(optionNames()).toEqual([MARIA_EMAIL_OPTION]));
    expect(listCustomers).toHaveBeenCalledTimes(1);
    expect(getCustomerLink).toHaveBeenCalledTimes(1);
    expect(getCustomer).not.toHaveBeenCalled();
  });

  it("no Trocar não oferece o atual, nem pela busca, nem o arquivado", async () => {
    getCustomerLink.mockResolvedValue(link(joao));
    const { field } = await openChoice(SWITCH);
    await userEvent.click(field);
    await screen.findByRole("option", { name: MARIA_PHONE_OPTION });
    expect(optionNames()).toEqual([MARIA_PHONE_OPTION, MARIA_EMAIL_OPTION]);
    await search(field, "joao");
    await screen.findByText("Nenhum cliente com “joao”.");
    expect(optionNames()).toEqual([]);
    await search(field, "antigo");
    await screen.findByText("Nenhum cliente com “antigo”.");
    expect(optionNames()).toEqual([]);
  });

  it("texto digitado sem escolher ninguém não associa nada", async () => {
    const { dialog, field } = await openChoice();
    await userEvent.type(field, "joao");
    await userEvent.keyboard("{Escape}");
    const submit = submitButton(dialog);
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    expect(within(dialog).getByText(PICK_ACTIVE)).toBeTruthy();
    await userEvent.click(submit);
    expect(assignCustomer).not.toHaveBeenCalled();
    expect(field.value).toBe("joao");
  });

  it("digitar depois de escolher desfaz a escolha: não associa quem saiu do campo", async () => {
    const { dialog, field } = await openChoice();
    await userEvent.click(field);
    await userEvent.click(
      await screen.findByRole("option", { name: JOAO_OPTION })
    );
    expect(field.value).toBe("João Lima");
    const submit = submitButton(dialog);
    expect(submit.getAttribute("aria-disabled")).toBeNull();
    await userEvent.type(field, "x");
    await userEvent.keyboard("{Escape}");
    expect(submit.getAttribute("aria-disabled")).toBe("true");
    await userEvent.click(submit);
    expect(assignCustomer).not.toHaveBeenCalled();
    expect(within(dialog).queryByText("(11) 90000-1234")).toBeNull();
  });

  it("homônimos se distinguem na lista e, escolhido um, o contato dele fica descrito no campo", async () => {
    const { dialog, field } = await openChoice();
    await userEvent.type(field, "maria");
    await userEvent.click(
      await screen.findByRole("option", { name: MARIA_EMAIL_OPTION })
    );
    expect(field.value).toBe("Maria Souza");
    const described = field.getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe(
      "maria.souza@atelie.com"
    );
    await userEvent.click(submitButton(dialog));
    expect(assignCustomer).toHaveBeenCalledWith(
      expect.objectContaining({ customerId: otherMaria })
    );
  });

  it("só com o teclado: Enter escolhe o destacado sem enviar; o envio é no botão", async () => {
    const { dialog, field } = await openChoice();
    act(() => field.focus());
    await userEvent.keyboard("joao{Enter}");
    expect(field.value).toBe("João Lima");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await userEvent.keyboard("{Enter}");
    expect(assignCustomer).not.toHaveBeenCalled();
    act(() => submitButton(dialog).focus());
    await userEvent.keyboard("{Enter}");
    expect(assignCustomer).toHaveBeenCalledWith(
      expect.objectContaining({ customerId: joao })
    );
  });

  it("Esc com a lista aberta fecha só a lista; fechada, fecha o diálogo e guarda a escolha", async () => {
    const { field } = await openChoice();
    await userEvent.click(field);
    await userEvent.click(
      await screen.findByRole("option", { name: JOAO_OPTION })
    );
    await userEvent.click(field);
    await screen.findByRole("listbox");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    expect(screen.getByRole("dialog")).toBeTruthy();

    act(() => field.focus());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: ASSOCIATE }));
    const reopened = await screen.findByRole("dialog");
    const again = await within(reopened).findByRole<HTMLInputElement>(
      "combobox",
      { name: "Cliente" }
    );
    expect(again.value).toBe("João Lima");
  });

  it("com o envio em andamento o campo fica desligado", async () => {
    assignCustomer.mockReturnValue(new Promise(() => undefined));
    const { dialog, field } = await openChoice();
    await userEvent.click(field);
    await userEvent.click(
      await screen.findByRole("option", { name: JOAO_OPTION })
    );
    expect(field.disabled).toBe(false);
    await userEvent.click(submitButton(dialog));
    await waitFor(() => expect(field.disabled).toBe(true));
  });
});
