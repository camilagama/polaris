// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { hasUnsentWork } from "../lib/unsent-work";
import { SaleCustomerPanel } from "./sale-customer-panel";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  get: vi.fn(),
  getCustomerLink: vi.fn(),
  list: vi.fn(),
}));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      create: api.create,
      findPossibleDuplicates: api.findPossibleDuplicates,
      get: api.get,
      list: api.list,
    },
    sale: {
      getCustomerLink: api.getCustomerLink,
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

vi.setConfig({ testTimeout: 20_000 });

type User = ReturnType<typeof userEvent.setup>;

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const ASSOCIATE = "Associar cliente";
const NEW = "Novo cliente";
const SUBMIT = { name: "Cadastrar cliente" };
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const NOTES_LABEL = /^Observações/;
const REGISTERED = "Cliente “Bia Souza” cadastrado.";
const SIMILAR = { name: "Já existe cliente parecido" };
const CONTACT_REQUIRED =
  "Informe ao menos um telefone ou e-mail para o cliente.";
const CHECK_FAILED =
  "Não foi possível verificar possíveis clientes repetidos. Tente novamente antes de salvar.";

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
    phone: "11900001234",
    status: "active",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
  };
}

const ANA = customer("a0000000-0000-4000-8000-000000000001", "Ana Lima");
const BIA = customer("b0000000-0000-4000-8000-000000000002", "Bia Souza");

const UNLINKED = {
  current: { customerId: null, version: 0 },
  history: [],
  saleId,
};

function panel() {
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

async function openChoice() {
  const user = userEvent.setup();
  panel();
  await user.click(await screen.findByRole("button", { name: ASSOCIATE }));
  const dialog = await screen.findByRole("dialog", { name: ASSOCIATE });
  await within(dialog).findByRole("button", { name: NEW });
  return { dialog, user };
}

async function openForm(user: User, dialog: HTMLElement) {
  await user.click(within(dialog).getByRole("button", { name: NEW }));
  return screen.findByRole("dialog", { name: NEW });
}

const field = (form: HTMLElement, label: RegExp) =>
  within(form).getByLabelText<HTMLInputElement>(label);

async function fillBia(user: User, form: HTMLElement) {
  await user.type(field(form, NAME_LABEL), BIA.name);
  await user.type(field(form, PHONE_LABEL), "11900001234");
}

const submit = (user: User, form: HTMLElement) =>
  user.click(within(form).getByRole("button", SUBMIT));

const formGone = () =>
  waitFor(() => expect(screen.queryByRole("dialog", { name: NEW })).toBeNull());

async function escapeForm(user: User) {
  await user.keyboard("{Escape}");
  await formGone();
}

async function searchFor(user: User, dialog: HTMLElement, typed: string) {
  const search = within(dialog).getByRole("combobox", { name: "Cliente" });
  await user.clear(search);
  await user.type(search, typed);
  await user.keyboard("{Escape}");
}

beforeEach(() => {
  window.history.replaceState(null, "", "/sales");
  window.sessionStorage.clear();
  window.localStorage.clear();
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.getCustomerLink.mockResolvedValue(UNLINKED);
  api.list.mockResolvedValue({ customers: [ANA] });
  api.findPossibleDuplicates.mockResolvedValue({ matches: [] });
  api.create.mockResolvedValue(BIA);
  api.get.mockResolvedValue(ANA);
});

afterEach(cleanup);

describe("what the new customer's form says and keeps", () => {
  it("says the check failed, not that the save did", async () => {
    api.findPossibleDuplicates.mockRejectedValue(
      new TypeError("Failed to fetch")
    );
    const { dialog, user } = await openChoice();
    const form = await openForm(user, dialog);
    await fillBia(user, form);

    await submit(user, form);

    expect(await within(form).findByText(CHECK_FAILED)).toBeTruthy();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("sends the notes that were typed", async () => {
    const { dialog, user } = await openChoice();
    const form = await openForm(user, dialog);
    await fillBia(user, form);
    await user.type(field(form, NOTES_LABEL), "Paga na sexta");

    await submit(user, form);
    await formGone();

    expect(api.create).toHaveBeenCalledWith(
      expect.objectContaining({ notes: "Paga na sexta" })
    );
  });

  it("stays busy while it saves, so a second touch creates nothing", async () => {
    api.create.mockReturnValue(new Promise(() => undefined));
    const { dialog, user } = await openChoice();
    const form = await openForm(user, dialog);
    await fillBia(user, form);
    await submit(user, form);

    const sending = await within(form).findByRole("button", {
      name: "Salvando…",
    });
    await user.click(sending);

    expect(api.create).toHaveBeenCalledTimes(1);
  });

  it("takes the failure away when the person types again", async () => {
    api.create.mockRejectedValue(new TypeError("Failed to fetch"));
    const { dialog, user } = await openChoice();
    const form = await openForm(user, dialog);
    await fillBia(user, form);
    await submit(user, form);
    await within(form).findByRole("alert");

    await user.type(field(form, NAME_LABEL), "s");

    expect(within(form).queryByRole("alert")).toBeNull();
  });

  it("takes the similar customers away when the person changes what was typed", async () => {
    api.findPossibleDuplicates.mockResolvedValue({
      matches: [{ customer: ANA, matchedBy: ["phone"] }],
    });
    const { dialog, user } = await openChoice();
    const form = await openForm(user, dialog);
    await fillBia(user, form);
    await submit(user, form);
    await within(form).findByRole("heading", SIMILAR);

    await user.type(field(form, PHONE_LABEL), "5");

    expect(within(form).queryByRole("heading", SIMILAR)).toBeNull();
    expect(
      within(form).queryByRole("button", { name: "Criar mesmo assim" })
    ).toBeNull();
  });

  it("opens again without the message of the missing contact", async () => {
    const { dialog, user } = await openChoice();
    const form = await openForm(user, dialog);
    await user.type(field(form, NAME_LABEL), "Bia");
    await submit(user, form);
    await within(form).findByText(CONTACT_REQUIRED);
    await escapeForm(user);

    const again = await openForm(user, dialog);

    expect(field(again, NAME_LABEL).value).toBe("Bia");
    expect(within(again).queryByText(CONTACT_REQUIRED)).toBeNull();
  });
});

describe("what the search writes in the new customer's form", () => {
  it("is not taken as typed work, and the next search replaces it", async () => {
    const { dialog, user } = await openChoice();
    await searchFor(user, dialog, "Zeca");
    await openForm(user, dialog);
    expect(hasUnsentWork()).toBe(false);
    await escapeForm(user);
    await searchFor(user, dialog, "Maria");

    const again = await openForm(user, dialog);

    expect(field(again, NAME_LABEL).value).toBe("Maria");
  });

  it("leaves no mark of the search after 'Cancelar', and the next search fills the form", async () => {
    const { dialog, user } = await openChoice();
    await searchFor(user, dialog, "Zeca");
    const form = await openForm(user, dialog);
    await user.click(within(form).getByRole("button", { name: "Cancelar" }));
    await formGone();
    expect(hasUnsentWork()).toBe(false);
    await searchFor(user, dialog, "Maria");

    const again = await openForm(user, dialog);

    expect(field(again, NAME_LABEL).value).toBe("Maria");
  });
});

describe("the notice of the customer registered", () => {
  async function registered() {
    const opened = await openChoice();
    const form = await openForm(opened.user, opened.dialog);
    await fillBia(opened.user, form);
    await submit(opened.user, form);
    await formGone();
    await within(opened.dialog).findByText(REGISTERED);
    return opened;
  }

  it("is gone when the choice of the customer is opened another time", async () => {
    const { user } = await registered();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(screen.getByRole("button", { name: ASSOCIATE }));
    const again = await screen.findByRole("dialog", { name: ASSOCIATE });

    expect(within(again).queryByText(REGISTERED)).toBeNull();
  });

  it("is gone once 'Novo cliente' is opened again", async () => {
    const { dialog, user } = await registered();
    await openForm(user, dialog);
    await escapeForm(user);

    expect(within(dialog).queryByText(REGISTERED)).toBeNull();
  });
});
