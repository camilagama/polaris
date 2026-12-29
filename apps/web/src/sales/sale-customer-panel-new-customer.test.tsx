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
const findPossibleDuplicates = vi.fn();
const createCustomer = vi.fn();
const upsertLocal = vi.fn();
/** The device's copy of the offline mode: absent unless a test turns it on. */
const device: { workspace: unknown } = { workspace: null };

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => device.workspace,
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
      reassignCustomer: (input: unknown) => reassignCustomer(input),
    },
  },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

import { CUSTOMER_EMAIL_INVALID_TEXT } from "../customers/customers-model";
import { toLocalCustomerRow } from "../customers/local-customers";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CHANGE_OUTCOME_UNKNOWN } from "../lib/rpc-error";
import { hasUnsentWork } from "../lib/unsent-work";
import { SaleCustomerPanel } from "./sale-customer-panel";

vi.setConfig({ testTimeout: 20_000 });

type User = ReturnType<typeof userEvent.setup>;

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ASSOCIATE = "Associar cliente";
const SWITCH = "Trocar cliente";
const NEW = "Novo cliente";
const REGISTER = "Cadastrar cliente";
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const EMAIL_LABEL = /^E-mail/;
const OLD_HINT = /Cadastre ou restaure/;
const REGISTERED = /cadastrado\./;
const ANA_OPTION = /Ana Lima/;

const ana = "a0000000-0000-4000-8000-000000000001";
const bia = "b0000000-0000-4000-8000-000000000002";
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

const ANA = customer(ana, "Ana Lima", { phone: "11988887777" });
const BIA = customer(bia, "Bia Souza", { phone: "11900001234" });
const OLD = customer(old, "Bia Antiga", { phone: "11900001234" }, "archived");

function link(customerId: string | null) {
  return {
    current: { customerId, version: customerId === null ? 0 : 1 },
    history: [],
    saleId,
  };
}

function panel(role = "owner") {
  return (
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role,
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

async function openChoice(name = ASSOCIATE, role = "owner") {
  const user = userEvent.setup();
  render(panel(role));
  await user.click(await screen.findByRole("button", { name }));
  const dialog = await screen.findByRole("dialog", { name });
  await waitFor(() =>
    expect(within(dialog).queryByText("Carregando clientes…")).toBeNull()
  );
  return { dialog, user };
}

async function openForm(user: User, dialog: HTMLElement) {
  await user.click(within(dialog).getByRole("button", { name: NEW }));
  return screen.findByRole("dialog", { name: NEW });
}

const field = (form: HTMLElement, label: RegExp) =>
  within(form).getByLabelText<HTMLInputElement>(label);

async function fill(
  user: User,
  form: HTMLElement,
  values: { email?: string; name?: string; phone?: string }
) {
  if (values.name) {
    await user.type(field(form, NAME_LABEL), values.name);
  }
  if (values.phone) {
    await user.type(field(form, PHONE_LABEL), values.phone);
  }
  if (values.email) {
    await user.type(field(form, EMAIL_LABEL), values.email);
  }
}

const submit = (user: User, form: HTMLElement) =>
  user.click(within(form).getByRole("button", { name: REGISTER }));

const formGone = () =>
  waitFor(() => expect(screen.queryByRole("dialog", { name: NEW })).toBeNull());

const searchField = (dialog: HTMLElement) =>
  within(dialog).getByRole<HTMLInputElement>("combobox", { name: "Cliente" });

/** The open list of a search with no match, found by its sentence: the rest of the dialog leaves the tree under it. */
async function emptyList(user: User, dialog: HTMLElement, typed: string) {
  await user.type(searchField(dialog), typed);
  const sentence = await screen.findByText(`Nenhum cliente com “${typed}”.`);
  const list = sentence.closest<HTMLElement>('[data-slot="combobox-content"]');
  if (!list) {
    throw new Error("the sentence is not in the list of suggestions");
  }
  return { list, sentence };
}

beforeEach(() => {
  for (const mock of [
    getCustomerLink,
    getCustomer,
    assignCustomer,
    reassignCustomer,
    listCustomers,
    findPossibleDuplicates,
    createCustomer,
    upsertLocal,
  ]) {
    mock.mockReset();
  }
  device.workspace = null;
  getCustomerLink.mockResolvedValue(link(null));
  listCustomers.mockResolvedValue({ customers: [ANA] });
  findPossibleDuplicates.mockResolvedValue({ matches: [] });
  createCustomer.mockResolvedValue(BIA);
  assignCustomer.mockResolvedValue({ changed: true, link: link(bia) });
  getCustomer.mockResolvedValue(BIA);
});

afterEach(cleanup);

describe("registering a customer inside the sale's choice of customer", () => {
  it("closes the form with the new customer chosen and leaves the association to the person", async () => {
    const { dialog, user } = await openChoice();
    const form = await openForm(user, dialog);
    await fill(user, form, { name: "Bia Souza", phone: "11900001234" });
    await submit(user, form);
    await formGone();

    expect(createCustomer).toHaveBeenCalledTimes(1);
    expect(createCustomer).toHaveBeenCalledWith({
      email: "",
      name: "Bia Souza",
      notes: "",
      organizationId,
      phone: "11900001234",
    });
    expect(searchField(dialog).value).toBe("Bia Souza");
    const notice = within(dialog).getByText("Cliente “Bia Souza” cadastrado.");
    await waitFor(() =>
      expect(document.activeElement?.contains(notice)).toBe(true)
    );
    expect(assignCustomer).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: ASSOCIATE }));
    expect(assignCustomer).toHaveBeenCalledWith(
      expect.objectContaining({ customerId: bia, saleId })
    );
  });

  it("asks for a name and for a phone or an e-mail, as the Clientes screen does", async () => {
    const { dialog, user } = await openChoice();
    const form = await openForm(user, dialog);
    await submit(user, form);
    await within(form).findByText("Informe o nome do cliente.");
    await fill(user, form, { name: "Bia Souza" });
    await submit(user, form);
    await within(form).findByText(
      "Informe ao menos um telefone ou e-mail para o cliente."
    );
    await fill(user, form, { email: "bia@" });
    await submit(user, form);
    await within(form).findByText(CUSTOMER_EMAIL_INVALID_TEXT);
    expect(findPossibleDuplicates).not.toHaveBeenCalled();
    expect(createCustomer).not.toHaveBeenCalled();
  });

  it("shows the similar customers before creating, and 'Usar existente' chooses one without leaving the sale", async () => {
    findPossibleDuplicates.mockResolvedValue({
      matches: [
        { customer: BIA, matchedBy: ["phone"] },
        { customer: OLD, matchedBy: ["phone"] },
      ],
    });
    const { dialog, user } = await openChoice();
    const form = await openForm(user, dialog);
    await fill(user, form, { name: "Bia", phone: "11900001234" });
    await submit(user, form);
    await within(form).findByRole("heading", {
      name: "Já existe cliente parecido",
    });
    expect(createCustomer).not.toHaveBeenCalled();
    expect(within(form).getByText("Arquivado")).toBeTruthy();
    expect(
      within(form).queryByRole("button", {
        name: "Usar existente: Bia Antiga",
      })
    ).toBeNull();
    expect(
      within(form).queryByText("Selecionar este cadastro não o restaura.")
    ).toBeNull();

    await user.click(
      within(form).getByRole("button", { name: "Usar existente: Bia Souza" })
    );
    await formGone();
    expect(searchField(dialog).value).toBe("Bia Souza");
    expect(createCustomer).not.toHaveBeenCalled();
    expect(assignCustomer).not.toHaveBeenCalled();
    expect(within(dialog).queryByText(REGISTERED)).toBeNull();
  });

  it("creates another one only on 'Criar mesmo assim'", async () => {
    findPossibleDuplicates.mockResolvedValue({
      matches: [{ customer: ANA, matchedBy: ["phone"] }],
    });
    const { dialog, user } = await openChoice();
    const form = await openForm(user, dialog);
    await fill(user, form, { name: "Bia Souza", phone: "11988887777" });
    await submit(user, form);
    await user.click(
      await within(form).findByRole("button", { name: "Criar mesmo assim" })
    );
    await formGone();
    expect(createCustomer).toHaveBeenCalledTimes(1);
    expect(searchField(dialog).value).toBe("Bia Souza");
  });

  it("does not offer the customer the sale already has as the existing one to change to", async () => {
    getCustomerLink.mockResolvedValue(link(ana));
    getCustomer.mockResolvedValue(ANA);
    findPossibleDuplicates.mockResolvedValue({
      matches: [{ customer: ANA, matchedBy: ["phone"] }],
    });
    const { dialog, user } = await openChoice(SWITCH);
    const form = await openForm(user, dialog);
    await fill(user, form, { name: "Ana", phone: "11988887777" });
    await submit(user, form);
    await within(form).findByRole("button", { name: "Criar mesmo assim" });
    expect(
      within(form).queryByRole("button", { name: "Usar existente: Ana Lima" })
    ).toBeNull();
  });

  it("closes only the form on 'Cancelar', and throws away what was typed", async () => {
    const { dialog, user } = await openChoice();
    await user.type(searchField(dialog), "Ana");
    await user.click(await screen.findByRole("option", { name: ANA_OPTION }));
    const form = await openForm(user, dialog);
    await fill(user, form, { name: "Bia Souza" });
    await user.click(within(form).getByRole("button", { name: "Cancelar" }));
    await formGone();
    expect(screen.getByRole("dialog", { name: ASSOCIATE })).toBe(dialog);
    expect(searchField(dialog).value).toBe("Ana Lima");
    const again = await openForm(user, dialog);
    expect(field(again, NAME_LABEL).value).toBe("");
  });

  it("closes only the form on Esc, and keeps what was typed", async () => {
    const { dialog, user } = await openChoice();
    const form = await openForm(user, dialog);
    await fill(user, form, { name: "Bia Souza" });
    await user.keyboard("{Escape}");
    await formGone();
    expect(screen.getByRole("dialog", { name: ASSOCIATE })).toBe(dialog);
    const again = await openForm(user, dialog);
    expect(field(again, NAME_LABEL).value).toBe("Bia Souza");
  });

  it("keeps what was typed when the connection cuts the save, and checks again before creating another", async () => {
    createCustomer.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { dialog, user } = await openChoice();
    const form = await openForm(user, dialog);
    await fill(user, form, { name: "Bia Souza", phone: "11900001234" });
    await submit(user, form);
    await within(form).findByText(CHANGE_OUTCOME_UNKNOWN);
    expect(field(form, NAME_LABEL).value).toBe("Bia Souza");
    expect(field(form, PHONE_LABEL).value).toBe("11900001234");

    // the server had saved it: the check of the second attempt finds it
    findPossibleDuplicates.mockResolvedValue({
      matches: [{ customer: BIA, matchedBy: ["phone"] }],
    });
    await submit(user, form);
    await within(form).findByRole("button", {
      name: "Usar existente: Bia Souza",
    });
    expect(findPossibleDuplicates).toHaveBeenCalledTimes(2);
    expect(createCustomer).toHaveBeenCalledTimes(1);
  });

  it("keeps the new customer chosen when a read of the list started before it lands after it", async () => {
    const { dialog, user } = await openChoice();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    let land: (value: unknown) => void = () => undefined;
    listCustomers.mockReturnValueOnce(
      new Promise((resolve) => {
        land = resolve;
      })
    );
    await user.click(screen.getByRole("button", { name: ASSOCIATE }));
    const reopened = await screen.findByRole("dialog", { name: ASSOCIATE });
    expect(reopened).not.toBe(dialog);
    const form = await openForm(user, reopened);
    await fill(user, form, { name: "Bia Souza", phone: "11900001234" });
    await submit(user, form);
    await formGone();
    await act(async () => {
      land({ customers: [ANA] });
      await Promise.resolve();
    });
    expect(listCustomers).toHaveBeenCalledTimes(2);
    expect(searchField(reopened).value).toBe("Bia Souza");
  });

  it("with the offline mode on, still checks and creates on the server, and only copies the confirmed row", async () => {
    // a copy with no queue: the duplicate check or a queued create on the device would fail
    device.workspace = {
      online: true,
      stores: {
        writer: { rows: () => Promise.resolve([]), upsert: upsertLocal },
      },
    };
    upsertLocal.mockRejectedValue(new Error("the copy cannot be written"));
    const { dialog, user } = await openChoice();
    const form = await openForm(user, dialog);
    await fill(user, form, { name: "Bia Souza", phone: "11900001234" });
    await submit(user, form);
    await formGone();

    expect(findPossibleDuplicates).toHaveBeenCalledTimes(1);
    expect(createCustomer).toHaveBeenCalledTimes(1);
    expect(upsertLocal).toHaveBeenCalledWith("customers", [
      toLocalCustomerRow(BIA),
    ]);
    expect(searchField(dialog).value).toBe("Bia Souza");
    expect(
      within(dialog).getByText("Cliente “Bia Souza” cadastrado.")
    ).toBeTruthy();
  });

  it.each([
    ["(11) 90000-1234", PHONE_LABEL],
    ["bia@atelie.com", EMAIL_LABEL],
    ["Bia Souza", NAME_LABEL],
  ])(
    "starts the form with %s, typed in the search, in the field it fits",
    async (typed, label) => {
      const { dialog, user } = await openChoice();
      await user.type(searchField(dialog), typed);
      await user.keyboard("{Escape}");
      const form = await openForm(user, dialog);
      const values = [NAME_LABEL, PHONE_LABEL, EMAIL_LABEL].map(
        (each) => field(form, each).value
      );
      expect(field(form, label).value).toBe(typed);
      expect(values.filter(Boolean)).toEqual([typed]);
    }
  );

  it("has no button for who cannot register a customer", async () => {
    const { dialog } = await openChoice(ASSOCIATE, "viewer");
    expect(searchField(dialog)).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: NEW })).toBeNull();
  });

  it("has the button, with the link, when there is no active customer, and the first one is chosen", async () => {
    listCustomers.mockResolvedValue({ customers: [] });
    const { dialog, user } = await openChoice();
    expect(
      within(dialog).getByText("Você ainda não tem cliente ativo.", {
        exact: false,
      })
    ).toBeTruthy();
    expect(within(dialog).queryByText(OLD_HINT)).toBeNull();
    expect(
      within(dialog)
        .getByRole("link", { name: "Abrir clientes" })
        .getAttribute("href")
    ).toBe("/customers");
    const form = await openForm(user, dialog);
    await fill(user, form, { name: "Bia Souza", phone: "11900001234" });
    await submit(user, form);
    await formGone();
    expect(searchField(dialog).value).toBe("Bia Souza");
  });

  it("says there is no other customer to change to, with the two ways out", async () => {
    getCustomerLink.mockResolvedValue(link(ana));
    getCustomer.mockResolvedValue(ANA);
    const { dialog } = await openChoice(SWITCH);
    const message = within(dialog).getByText(
      "Nenhum outro cliente ativo para escolher.",
      { exact: false }
    );
    expect(message.textContent).toBe(
      "Nenhum outro cliente ativo para escolher. Abrir clientes"
    );
    expect(within(dialog).getByRole("button", { name: NEW })).toBeTruthy();
  });
});

describe("'Novo cliente' inside the list of a search with no match", () => {
  it.each([
    ["(11) 90000-1234", PHONE_LABEL],
    ["zeca@atelie.com", EMAIL_LABEL],
    ["Zeca", NAME_LABEL],
  ])(
    "comes under the sentence and opens the form with %s in the field it fits",
    async (typed, label) => {
      const { dialog, user } = await openChoice();
      const { list, sentence } = await emptyList(user, dialog, typed);
      const inside = within(list).getByRole("button", { name: NEW });
      expect(sentence.compareDocumentPosition(inside)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING
      );
      await user.click(inside);
      const form = await screen.findByRole("dialog", { name: NEW });
      const values = [NAME_LABEL, PHONE_LABEL, EMAIL_LABEL].map(
        (each) => field(form, each).value
      );
      expect(field(form, label).value).toBe(typed);
      expect(values.filter(Boolean)).toEqual([typed]);
    }
  );

  it("is reached by Tab from the field, Shift+Tab goes back to it, and Enter on it opens the form", async () => {
    const { dialog, user } = await openChoice();
    const { list } = await emptyList(user, dialog, "Zeca");
    const search = document.activeElement;
    const inside = within(list).getByRole("button", { name: NEW });
    await user.tab();
    expect(document.activeElement).toBe(inside);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(search);
    await user.tab();
    await user.keyboard("{Enter}");
    await screen.findByRole("dialog", { name: NEW });
  });

  it.each(["Cancelar", "Escape"])(
    "leaves the focus inside the choice of the customer after '%s' on the form",
    async (way) => {
      const { dialog, user } = await openChoice();
      const { list } = await emptyList(user, dialog, "Zeca");
      await user.click(within(list).getByRole("button", { name: NEW }));
      const form = await screen.findByRole("dialog", { name: NEW });
      if (way === "Escape") {
        await user.keyboard("{Escape}");
      } else {
        await user.click(within(form).getByRole("button", { name: way }));
      }
      await formGone();
      const under = within(dialog).getByRole("button", { name: NEW });
      await waitFor(() => expect(document.activeElement).toBe(under));
    }
  );

  it("has no button for who cannot register a customer", async () => {
    const { dialog, user } = await openChoice(ASSOCIATE, "viewer");
    const { list } = await emptyList(user, dialog, "Zeca");
    expect(within(list).queryByRole("button", { name: NEW })).toBeNull();
    expect(screen.queryByText(NEW)).toBeNull();
  });
});

describe("'Novo cliente' while the list of customers was not read", () => {
  it("is not offered when the read fails, as with no connection: only 'Tentar novamente'", async () => {
    listCustomers.mockRejectedValue(new TypeError("Failed to fetch"));
    const { dialog } = await openChoice();
    await within(dialog).findByRole("button", { name: "Tentar novamente" });
    expect(within(dialog).queryByRole("button", { name: NEW })).toBeNull();
  });
});

describe("what was typed in the new customer and the way the choice closes", () => {
  async function typedThenEscaped(name: string) {
    if (name === SWITCH) {
      getCustomerLink.mockResolvedValue(link(ana));
      getCustomer.mockResolvedValue(ANA);
      listCustomers.mockResolvedValue({ customers: [ANA, BIA] });
    }
    const opened = await openChoice(name);
    const form = await openForm(opened.user, opened.dialog);
    await fill(opened.user, form, { name: "Zeca" });
    await opened.user.keyboard("{Escape}");
    await formGone();
    expect(hasUnsentWork()).toBe(true);
    return opened;
  }

  const choiceGone = (name: string) =>
    waitFor(() => expect(screen.queryByRole("dialog", { name })).toBeNull());

  async function reopenForm(user: User, name: string) {
    await user.click(screen.getByRole("button", { name }));
    const dialog = await screen.findByRole("dialog", { name });
    await within(dialog).findByRole("button", { name: NEW });
    return openForm(user, dialog);
  }

  it.each([ASSOCIATE, SWITCH])(
    "is thrown away by 'Cancelar' of '%s', which frees the swap of the build",
    async (name) => {
      const { dialog, user } = await typedThenEscaped(name);
      await user.click(
        within(dialog).getByRole("button", { name: "Cancelar" })
      );
      await choiceGone(name);
      expect(hasUnsentWork()).toBe(false);
      const form = await reopenForm(user, name);
      expect(field(form, NAME_LABEL).value).toBe("");
    }
  );

  it.each(["Escape", "Fechar"])(
    "is kept when the choice closes by %s",
    async (way) => {
      const { dialog, user } = await typedThenEscaped(ASSOCIATE);
      if (way === "Escape") {
        await user.keyboard("{Escape}");
      } else {
        await user.click(within(dialog).getByRole("button", { name: way }));
      }
      await choiceGone(ASSOCIATE);
      expect(hasUnsentWork()).toBe(true);
      const form = await reopenForm(user, ASSOCIATE);
      expect(field(form, NAME_LABEL).value).toBe("Zeca");
    }
  );
});
