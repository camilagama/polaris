// @vitest-environment happy-dom
import type {
  CustomerDuplicateMatchReadModel,
  CustomerReadModel,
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

const list = vi.fn();
const findPossibleDuplicates = vi.fn();
const create = vi.fn();
const archive = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    customer: {
      archive: (input: unknown) => archive(input),
      create: (input: unknown) => create(input),
      findPossibleDuplicates: (input: unknown) => findPossibleDuplicates(input),
      list: (input: unknown) => list(input),
    },
  },
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  workerAnswers: () => Promise.resolve(true),
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import { CHANGE_OUTCOME_UNKNOWN } from "../lib/rpc-error";
import {
  CONTACT_REQUIRED_TEXT,
  CUSTOMER_EMAIL_INVALID_TEXT,
  customerErrorMessage,
} from "./customers-model";
import { CustomersPage } from "./customers-page";

type User = ReturnType<typeof userEvent.setup>;

const NOW = new Date("2026-11-15T15:00:00.000Z");
const organizationId = "org_1";
const REVISE_FIELDS = /Revise os campos/;
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const EMAIL_LABEL = /^E-mail/;
const GENERIC_REFUSAL = /Confira o nome/;
const ACTIONS_BUTTON = "Mais ações para Ana Lima";
const NEW_BUTTON = { name: "Novo cliente" };
const SUBMIT_BUTTON = { name: "Cadastrar cliente" };
const ANA_NOTICE = "Cliente “Ana Lima” cadastrado.";
const REVIEW_NOTICE =
  "Cadastro existente selecionado para revisão. Nenhum dado foi mesclado.";
const ARCHIVED_NOTICE =
  "Cadastro existente selecionado. Ele continua arquivado até você restaurá-lo.";

const failure = (code: string, reason: string, status: number) =>
  Object.assign(new Error(reason), { code, data: { reason }, status });

function customer(
  overrides: Partial<CustomerReadModel> = {}
): CustomerReadModel {
  return {
    anonymizedAt: null,
    archivedAt: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    email: null,
    id: "0199c2d0-0000-7000-8000-000000000061",
    name: "Ana Lima",
    notes: null,
    organizationId,
    phone: "11900000001",
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

function match(existing: CustomerReadModel): CustomerDuplicateMatchReadModel {
  return { customer: existing, matchedBy: ["phone"] };
}

function renderPage() {
  return render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <CustomersPage />
    </StaticOrganizationProvider>
  );
}

async function openPage(user: User) {
  renderPage();
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  await user.click(await screen.findByRole("button", NEW_BUTTON));
  await screen.findByRole("dialog");
}

async function fillAna(user: User, phone = "11900000001") {
  await user.type(screen.getByLabelText(NAME_LABEL), "Ana Lima");
  await user.type(screen.getByLabelText(PHONE_LABEL), phone);
}

async function submit(user: User) {
  await user.click(screen.getByRole("button", SUBMIT_BUTTON));
}

const listedStatuses = () =>
  list.mock.calls.map(([input]) => (input as { status: string }).status);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  archive.mockImplementation(() => Promise.reject(new Error("not expected")));
  window.history.replaceState(null, "", "/customers");
  list.mockImplementation(() => Promise.resolve({ customers: [] }));
  findPossibleDuplicates.mockImplementation(() =>
    Promise.resolve({ matches: [] })
  );
  create.mockImplementation(() => Promise.resolve({ customer: customer() }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("CustomersPage: contact before the server", () => {
  it("asks for a phone or an e-mail without calling the server, sends the focus to the phone and clears the message when the e-mail is typed", async () => {
    const user = userEvent.setup();
    await openPage(user);
    await user.type(screen.getByLabelText(NAME_LABEL), "Ana Lima");

    await submit(user);

    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByText(CONTACT_REQUIRED_TEXT)).toBeTruthy();
    expect(findPossibleDuplicates).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    const phone = screen.getByLabelText(PHONE_LABEL);
    await waitFor(() => expect(document.activeElement).toBe(phone));

    await user.type(screen.getByLabelText(EMAIL_LABEL), "a");

    expect(within(dialog).queryByText(CONTACT_REQUIRED_TEXT)).toBeNull();
  });
});

describe("CustomersPage: e-mail before the server", () => {
  it("marks only the e-mail, ties it to the sentence, sends the focus to it and does not call the server for a malformed e-mail", async () => {
    const user = userEvent.setup();
    await openPage(user);
    await fillAna(user);
    await user.type(screen.getByLabelText(EMAIL_LABEL), "abc@");

    await submit(user);

    const dialog = screen.getByRole("dialog");
    await within(dialog).findByText(CUSTOMER_EMAIL_INVALID_TEXT);
    const sentence = document.getElementById("customer-contact-error");
    expect(sentence?.textContent).toBe(CUSTOMER_EMAIL_INVALID_TEXT);
    const email = screen.getByLabelText(EMAIL_LABEL);
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(email.getAttribute("aria-describedby")).toBe(
      "customer-contact-error"
    );
    const phone = screen.getByLabelText(PHONE_LABEL);
    expect(phone.getAttribute("aria-invalid")).toBeNull();
    expect(phone.getAttribute("aria-describedby")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(email));
    expect(findPossibleDuplicates).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(within(dialog).queryByText(GENERIC_REFUSAL)).toBeNull();

    await user.type(email, "x");

    expect(within(dialog).queryByText(CUSTOMER_EMAIL_INVALID_TEXT)).toBeNull();
    expect(email.getAttribute("aria-invalid")).toBeNull();
  });

  it("saves with a phone and an empty e-mail", async () => {
    const user = userEvent.setup();
    await openPage(user);
    await fillAna(user);

    await submit(user);

    expect(await screen.findByText(ANA_NOTICE)).toBeTruthy();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("saves once the e-mail is complete", async () => {
    const user = userEvent.setup();
    await openPage(user);
    await fillAna(user);
    await user.type(screen.getByLabelText(EMAIL_LABEL), "ana@exemplo.com");

    await submit(user);

    expect(await screen.findByText(ANA_NOTICE)).toBeTruthy();
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("CustomersPage: a clean registration", () => {
  it("checks for duplicates once, then creates with the typed data, closes the form, says it and reads the list again", async () => {
    const user = userEvent.setup();
    await openPage(user);
    await fillAna(user);

    await submit(user);

    expect(await screen.findByText(ANA_NOTICE)).toBeTruthy();
    expect(findPossibleDuplicates).toHaveBeenCalledTimes(1);
    expect(findPossibleDuplicates).toHaveBeenCalledWith({
      email: "",
      organizationId,
      phone: "11900000001",
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      email: "",
      name: "Ana Lima",
      notes: "",
      organizationId,
      phone: "11900000001",
    });
    expect(findPossibleDuplicates.mock.invocationCallOrder[0]).toBeLessThan(
      create.mock.invocationCallOrder[0] ?? 0
    );
    expect(
      screen.getByRole("button", { name: "Cadastrar outro" })
    ).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('opens an empty form from "Cadastrar outro" and takes the notice away', async () => {
    const user = userEvent.setup();
    await openPage(user);
    await fillAna(user);
    await submit(user);
    await screen.findByText(ANA_NOTICE);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(screen.getByRole("button", { name: "Cadastrar outro" }));

    const dialog = await screen.findByRole("dialog");
    const name = within(dialog).getByLabelText(NAME_LABEL) as HTMLInputElement;
    expect(name.value).toBe("");
    expect(screen.queryByText(ANA_NOTICE)).toBeNull();
  });

  it('does not offer "Cadastrar outro" on the notice of another action after it was used', async () => {
    const ana = customer();
    list.mockImplementation(() => Promise.resolve({ customers: [ana] }));
    archive.mockImplementation(() =>
      Promise.resolve({
        customer: {
          ...ana,
          archivedAt: NOW.toISOString(),
          status: "archived",
        },
      })
    );
    const user = userEvent.setup();
    await openPage(user);
    await fillAna(user, "11900000002");
    await submit(user);
    await screen.findByText(ANA_NOTICE);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Cadastrar outro" }));
    await screen.findByRole("dialog");
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(
      await screen.findByRole("button", { name: ACTIONS_BUTTON })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));

    expect(
      await screen.findByText("Cliente “Ana Lima” arquivado.")
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Cadastrar outro" })
    ).toBeNull();
  });
});

const EXISTING_PHONE = "11900000001";
const TYPED_PHONE = "11900000009";

function existingCustomer(overrides: Partial<CustomerReadModel> = {}) {
  return customer({
    email: "souza@exemplo.com",
    name: "Ana Souza",
    phone: EXISTING_PHONE,
    ...overrides,
  });
}

function expectExistingInForm() {
  const value = (label: RegExp) =>
    (screen.getByLabelText(label) as HTMLInputElement).value;
  expect(value(NAME_LABEL)).toBe("Ana Souza");
  expect(value(PHONE_LABEL)).toBe(EXISTING_PHONE);
  expect(value(EMAIL_LABEL)).toBe("souza@exemplo.com");
}

describe("CustomersPage: possible duplicates", () => {
  beforeEach(() => {
    findPossibleDuplicates.mockImplementation(() =>
      Promise.resolve({ matches: [match(existingCustomer())] })
    );
  });

  it("shows the panel and creates nothing until the person chooses", async () => {
    const user = userEvent.setup();
    await openPage(user);
    await fillAna(user, TYPED_PHONE);

    await submit(user);

    expect(await screen.findByText("Já existe cliente parecido")).toBeTruthy();
    expect(screen.getByText("Mesmo telefone")).toBeTruthy();
    expect(screen.getByText("Ana Souza", { selector: "strong" })).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    expect(screen.queryByText(ANA_NOTICE)).toBeNull();
  });

  it("creates anyway once, without checking again", async () => {
    const user = userEvent.setup();
    await openPage(user);
    await fillAna(user, TYPED_PHONE);
    await submit(user);

    await user.click(
      await screen.findByRole("button", { name: "Criar mesmo assim" })
    );

    expect(await screen.findByText(ANA_NOTICE)).toBeTruthy();
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      email: "",
      name: "Ana Lima",
      notes: "",
      organizationId,
      phone: TYPED_PHONE,
    });
    expect(findPossibleDuplicates).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Já existe cliente parecido")).toBeNull();
  });

  it("uses the existing customer: opens its edit, creates nothing and says nothing was merged", async () => {
    const user = userEvent.setup();
    await openPage(user);
    await fillAna(user, TYPED_PHONE);
    await submit(user);

    await user.click(
      await screen.findByRole("button", { name: "Usar existente: Ana Souza" })
    );

    expect(await screen.findByText(REVIEW_NOTICE)).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Salvar alterações" })
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Editar cliente" })
    ).toBeTruthy();
    expectExistingInForm();
    expect(listedStatuses()).toEqual(["active"]);
  });

  it("says an archived customer stays archived and reads the archived list", async () => {
    findPossibleDuplicates.mockImplementation(() =>
      Promise.resolve({
        matches: [
          match(
            existingCustomer({
              archivedAt: "2026-11-01T12:00:00.000Z",
              status: "archived",
            })
          ),
        ],
      })
    );
    const user = userEvent.setup();
    await openPage(user);
    await fillAna(user, TYPED_PHONE);
    await submit(user);

    await user.click(
      await screen.findByRole("button", { name: "Usar existente: Ana Souza" })
    );

    expect(await screen.findByText(ARCHIVED_NOTICE)).toBeTruthy();
    expect(screen.queryByText(REVIEW_NOTICE)).toBeNull();
    expectExistingInForm();
    await waitFor(() =>
      expect(listedStatuses()).toEqual(["active", "archived"])
    );
    expect(create).not.toHaveBeenCalled();
  });
});

describe("CustomersPage: a save that fails", () => {
  it("keeps the form open with what was typed, says why, and does not read the list or announce a registration", async () => {
    const error = failure("CONFLICT", "conflict", 409);
    create.mockImplementation(() => Promise.reject(error));
    const user = userEvent.setup();
    await openPage(user);
    await fillAna(user);

    await submit(user);

    const dialog = screen.getByRole("dialog");
    const alert = await within(dialog).findByText(
      customerErrorMessage(error, "save")
    );
    expect(alert).toBeTruthy();
    expect(
      (within(dialog).getByLabelText(NAME_LABEL) as HTMLInputElement).value
    ).toBe("Ana Lima");
    expect(
      (within(dialog).getByLabelText(PHONE_LABEL) as HTMLInputElement).value
    ).toBe("11900000001");
    expect(screen.queryByText(ANA_NOTICE)).toBeNull();
    expect(list).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole("button", SUBMIT_BUTTON)).toBeTruthy();
    expect(within(dialog).queryByText("Salvando…")).toBeNull();
  });
});

describe("CustomersPage: a save whose answer the connection cut", () => {
  it("keeps the form, says it does not know whether it was saved, never asks to revise the fields and reads the list again", async () => {
    create.mockImplementation(() =>
      Promise.reject(new TypeError("Failed to fetch"))
    );
    const user = userEvent.setup();
    await openPage(user);
    await fillAna(user);

    await submit(user);

    const dialog = screen.getByRole("dialog");
    expect(
      await within(dialog).findByText(CHANGE_OUTCOME_UNKNOWN)
    ).toBeTruthy();
    expect(within(dialog).queryByText(REVISE_FIELDS)).toBeNull();
    expect(
      (within(dialog).getByLabelText(NAME_LABEL) as HTMLInputElement).value
    ).toBe("Ana Lima");
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("CustomersPage: the draft when the form closes", () => {
  it("keeps the draft after Esc and throws it away after Cancelar", async () => {
    const user = userEvent.setup();
    await openPage(user);
    await user.type(screen.getByLabelText(NAME_LABEL), "Ana");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", NEW_BUTTON));

    const reopened = (await screen.findByLabelText(
      NAME_LABEL
    )) as HTMLInputElement;
    expect(reopened.value).toBe("Ana");

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", NEW_BUTTON));

    const cleared = (await screen.findByLabelText(
      NAME_LABEL
    )) as HTMLInputElement;
    expect(cleared.value).toBe("");
  });
});
