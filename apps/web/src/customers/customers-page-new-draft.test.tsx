// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { hasUnsentWork } from "../lib/unsent-work";
import { CustomersPage } from "./customers-page";
import { toLocalCustomerRow } from "./local-customers";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
}));

/** The copy of this device without a connection; null is the screen that reads from the server. */
const device = vi.hoisted(() => ({
  workspace: null as unknown,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { customer: api } }));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
  workerAnswers: () => Promise.resolve(true),
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => device.workspace,
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const ana: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: "0199c2d0-0000-7000-8000-000000000071",
  name: "Ana Lima",
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: "11900000001",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 3,
};
const abel: CustomerReadModel = {
  ...ana,
  id: "0199c2d0-0000-7000-8000-000000000072",
  name: "Abel Dias",
  phone: "11900000002",
  version: 1,
};
const TYPED = {
  email: "bia@exemplo.com",
  name: "Bia",
  notes: "prefere à tarde",
  phone: "21988887777",
};
const EMPTY = { email: "", name: "", notes: "", phone: "" };
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const EMAIL_LABEL = /^E-mail/;
const NOTES_LABEL = /^Observações/;
const EDIT_ANA = /Editar Ana Lima/;
const EDIT_ABEL = /Editar Abel Dias/;
const CREATE = { name: "Cadastrar cliente" };

/** What the server holds for the active tab; a test changes it to stand for another device. */
let active: CustomerReadModel[] = [];

type User = ReturnType<typeof userEvent.setup>;

function renderPage() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

const field = (label: RegExp) =>
  screen.getByLabelText(label) as HTMLInputElement;

const values = () => ({
  email: field(EMAIL_LABEL).value,
  name: field(NAME_LABEL).value,
  notes: field(NOTES_LABEL).value,
  phone: field(PHONE_LABEL).value,
});

const gone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function pressEscape(user: User) {
  await user.keyboard("{Escape}");
  await gone();
}

async function press(user: User, name: string) {
  await user.click(screen.getByRole("button", { name }));
}

async function openNew(user: User) {
  await user.click(await screen.findByRole("button", { name: "Novo cliente" }));
  await screen.findByRole("dialog", { name: "Novo cliente" });
}

async function openEdit(user: User, row: RegExp = EDIT_ABEL) {
  await user.click(await screen.findByRole("button", { name: row }));
  await screen.findByRole("dialog", { name: "Editar cliente" });
}

/** A new customer with every field typed, closed by Esc. */
async function leaveNewTyped(user: User) {
  await openNew(user);
  await user.type(field(NAME_LABEL), TYPED.name);
  await user.type(field(PHONE_LABEL), TYPED.phone);
  await user.type(field(EMAIL_LABEL), TYPED.email);
  await user.type(field(NOTES_LABEL), TYPED.notes);
  await pressEscape(user);
}

async function lookAtAbel(user: User) {
  await openEdit(user);
  await pressEscape(user);
}

async function rowAction(user: User, customer: string, action: string) {
  await press(user, `Mais ações para ${customer}`);
  await user.click(await screen.findByRole("menuitem", { name: action }));
}

beforeEach(() => {
  device.workspace = null;
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  active = [ana, abel];
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({ customers: status === "active" ? active : [] })
  );
  api.findPossibleDuplicates.mockResolvedValue({ matches: [] });
  api.create.mockResolvedValue({ customer: ana });
  api.update.mockResolvedValue({ changed: true, customer: abel });
});

afterEach(cleanup);

describe("Clientes: o cliente novo tem a sua vaga", () => {
  it("Novo cliente, Esc, abrir um cliente, fechar, Novo cliente: tudo volta", async () => {
    const user = renderPage();
    await leaveNewTyped(user);

    await openEdit(user);
    expect(values()).toEqual({
      ...EMPTY,
      name: "Abel Dias",
      phone: "11900000002",
    });
    await press(user, "Fechar");
    await gone();
    await openNew(user);

    expect(values()).toEqual(TYPED);
  });

  it("salvar a edição do outro cliente não mexe no novo", async () => {
    const user = renderPage();
    await leaveNewTyped(user);

    await openEdit(user);
    await user.type(field(NAME_LABEL), " Neto");
    await press(user, "Salvar alterações");
    await gone();
    await openNew(user);

    expect(api.update).toHaveBeenCalledTimes(1);
    expect(values()).toEqual(TYPED);
  });

  it("depois de olhar outro cliente, a proteção de saída ainda conta o rascunho novo", async () => {
    const user = renderPage();
    await leaveNewTyped(user);

    await openEdit(user);
    expect(hasUnsentWork()).toBe(true);
    await pressEscape(user);

    expect(hasUnsentWork()).toBe(true);
  });

  it("Usar existente descarta o novo, mesmo trazido de volta depois de olhar outro cliente", async () => {
    api.findPossibleDuplicates.mockResolvedValue({
      matches: [{ customer: ana, matchedBy: ["phone"] }],
    });
    const user = renderPage();
    await leaveNewTyped(user);
    await lookAtAbel(user);
    await openNew(user);
    expect(values()).toEqual(TYPED);

    await press(user, "Cadastrar cliente");
    await user.click(
      await screen.findByRole("button", { name: "Usar existente: Ana Lima" })
    );
    await pressEscape(user);

    expect(hasUnsentWork()).toBe(false);
    await openNew(user);
    expect(values()).toEqual(EMPTY);
  });

  it("Cancelar na edição não mexe no novo, e Cancelar no novo o descarta", async () => {
    const user = renderPage();
    await leaveNewTyped(user);

    await openEdit(user);
    await user.type(field(NAME_LABEL), " Neto");
    await press(user, "Cancelar");
    await gone();
    await openNew(user);
    expect(values()).toEqual(TYPED);

    await press(user, "Cancelar");
    await gone();
    await waitFor(() => expect(hasUnsentWork()).toBe(false));
    await openNew(user);
    expect(values()).toEqual(EMPTY);
  });

  it("o cadastro feito descarta o novo", async () => {
    const user = renderPage();
    await leaveNewTyped(user);
    await lookAtAbel(user);
    await openNew(user);

    await press(user, "Cadastrar cliente");
    await gone();

    expect(api.create).toHaveBeenCalledWith(expect.objectContaining(TYPED));
    await waitFor(() => expect(hasUnsentWork()).toBe(false));
    await openNew(user);
    expect(values()).toEqual(EMPTY);
  });

  it("Cadastrar cliente, da busca, traz o rascunho novo em vez do que foi buscado", async () => {
    const user = renderPage();
    await leaveNewTyped(user);
    await lookAtAbel(user);

    await user.type(screen.getByLabelText("Buscar cliente"), "Caio");
    await user.click(await screen.findByRole("button", CREATE));
    await screen.findByRole("dialog", { name: "Novo cliente" });

    expect(values()).toEqual(TYPED);
  });

  it("arquivar o cliente da edição guardada descarta só a edição", async () => {
    api.archive.mockResolvedValue({
      customer: { ...abel, status: "archived" },
    });
    const user = renderPage();
    await leaveNewTyped(user);
    await openEdit(user);
    await user.type(field(NAME_LABEL), " Neto");
    await pressEscape(user);

    await rowAction(user, "Abel Dias", "Arquivar");
    await screen.findByText("Cliente “Abel Dias” arquivado.");

    await openNew(user);
    expect(values()).toEqual(TYPED);
    await press(user, "Cancelar");
    await gone();
    await waitFor(() => expect(hasUnsentWork()).toBe(false));
  });

  it("sem conexão é igual", async () => {
    const stores = {
      deviceId: "device-1",
      lease: "lease-1",
      organizationId: ORGANIZATION.id,
      outbox: { snapshot: () => Promise.resolve({ commands: [] }) },
      writer: {
        rows: () =>
          Promise.resolve([toLocalCustomerRow(ana), toLocalCustomerRow(abel)]),
      },
    };
    device.workspace = {
      dataVersion: 0,
      online: false,
      runtime: {},
      stores,
    };
    const user = renderPage();
    await leaveNewTyped(user);
    await lookAtAbel(user);

    await openNew(user);

    expect(values()).toEqual(TYPED);
  });
});

describe("Clientes: a edição tem uma vaga só", () => {
  it("passar pelo Novo cliente não a descarta, e o que foi digitado nela volta", async () => {
    const user = renderPage();
    await openEdit(user, EDIT_ANA);
    await user.type(field(NAME_LABEL), " Souza");
    await pressEscape(user);
    await leaveNewTyped(user);

    await openEdit(user, EDIT_ANA);

    expect(field(NAME_LABEL).value).toBe("Ana Lima Souza");
    await pressEscape(user);
    await openNew(user);
    expect(values()).toEqual(TYPED);
  });

  it.each([
    ["como estava", 3, "Ana Lima Souza"],
    ["com o cadastro atual, se ele mudou em outro aparelho", 4, "Ana Lima"],
  ])(
    "Usar existente do mesmo cliente abre a edição %s",
    async (_, version, name) => {
      api.findPossibleDuplicates.mockResolvedValue({
        matches: [{ customer: { ...ana, version }, matchedBy: ["phone"] }],
      });
      const user = renderPage();
      await openEdit(user, EDIT_ANA);
      await user.type(field(NAME_LABEL), " Souza");
      await pressEscape(user);
      await openNew(user);
      await user.type(field(NAME_LABEL), "Bia");
      await user.type(field(PHONE_LABEL), "11900000001");
      await press(user, "Cadastrar cliente");

      await user.click(
        await screen.findByRole("button", { name: "Usar existente: Ana Lima" })
      );

      expect(field(NAME_LABEL).value).toBe(name);
    }
  );

  it("abrir a edição de outro cliente a descarta, sem tocar no novo", async () => {
    const user = renderPage();
    await openEdit(user, EDIT_ANA);
    await user.type(field(NAME_LABEL), " Souza");
    await pressEscape(user);

    await lookAtAbel(user);

    expect(hasUnsentWork()).toBe(false);
    await openEdit(user, EDIT_ANA);
    expect(field(NAME_LABEL).value).toBe("Ana Lima");
  });

  it("aberta sem digitar não vira rascunho: reabre o cadastro como está agora", async () => {
    api.archive.mockResolvedValue({
      customer: { ...abel, status: "archived" },
    });
    const user = renderPage();
    await openEdit(user, EDIT_ANA);
    await pressEscape(user);
    active = [{ ...ana, phone: "11911112222", version: 4 }, abel];
    await rowAction(user, "Abel Dias", "Arquivar");
    await screen.findByText("Cliente “Abel Dias” arquivado.");

    await openEdit(user, EDIT_ANA);

    expect(field(PHONE_LABEL).value).toBe("11911112222");
  });

  it.each(["Cadastrar cliente", "Cancelar"])(
    "%s no novo não tira da edição guardada a versão lida no conflito",
    async (ending) => {
      api.update.mockRejectedValueOnce(
        Object.assign(new Error("customer_version_conflict"), {
          code: "CONFLICT",
          data: { reason: "customer_version_conflict" },
          status: 409,
        })
      );
      const user = renderPage();
      await openEdit(user, EDIT_ANA);
      await user.type(field(NAME_LABEL), " Souza");
      active = [{ ...ana, version: 5 }, abel];
      await press(user, "Salvar alterações");
      await screen.findByRole("alert");
      await waitFor(() =>
        expect(
          screen
            .getByRole("button", { name: "Salvar alterações" })
            .hasAttribute("disabled")
        ).toBe(false)
      );
      await pressEscape(user);
      await openNew(user);
      await user.type(field(NAME_LABEL), "Bia");
      await user.type(field(PHONE_LABEL), TYPED.phone);
      await press(user, ending);
      await gone();

      await openEdit(user, EDIT_ANA);
      await press(user, "Salvar alterações");

      await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
      expect(api.update.mock.calls[1]?.[0]).toMatchObject({
        expectedVersion: 5,
        name: "Ana Lima Souza",
      });
    }
  );
});
