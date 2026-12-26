// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";
import { toLocalCustomerRow } from "./local-customers";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
}));

/** The copy of this device; null is the screen that reads from the server. */
const device = vi.hoisted(() => ({
  workspace: null as unknown,
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { customer: api } }));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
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
  version: 1,
};

const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const EMAIL_LABEL = /^E-mail/;
const EDIT_ANA = /Editar Ana Lima/;
const NOTHING_FOUND = /Nenhum cliente com/;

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

const searchBox = () =>
  screen.getByLabelText("Buscar cliente") as HTMLInputElement;

async function search(user: User, text: string) {
  await screen.findByRole("button", { name: EDIT_ANA });
  await user.type(searchBox(), text);
}

async function open(user: User, button: string) {
  await user.click(await screen.findByRole("button", { name: button }));
  await screen.findByRole("dialog", { name: "Novo cliente" });
}

interface Typed {
  email?: string;
  name?: string;
  phone?: string;
}

/** Replaces what a field holds (the search may have filled it); a field left out stays as it is. */
async function replace(user: User, label: RegExp, text: string | undefined) {
  if (text !== undefined) {
    await user.clear(field(label));
    await user.type(field(label), text);
  }
}

async function fill(user: User, { email, name, phone }: Typed) {
  await replace(user, NAME_LABEL, name);
  await replace(user, PHONE_LABEL, phone);
  await replace(user, EMAIL_LABEL, email);
}

/** The submit of the form has the same name as the button of the search, which is out of the tree while it is open. */
async function save(user: User, button = "Cadastrar cliente") {
  await user.click(screen.getByRole("button", { name: button }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

async function expectWholeList() {
  expect(searchBox().value).toBe("");
  expect(await screen.findByRole("button", { name: EDIT_ANA })).toBeTruthy();
  expect(screen.queryByText(NOTHING_FOUND)).toBeNull();
}

function useDeviceCopy(online: boolean) {
  let commands: object[] = [];
  let rows: unknown[] = [toLocalCustomerRow(ana)];
  const stores = {
    deviceId: "device-1",
    lease: "lease-1",
    organizationId: ORGANIZATION.id,
    outbox: {
      enqueue: (command: object) => {
        const queued = {
          ...command,
          createdAt: "2026-10-14T12:00:00.000Z",
          rejection: null,
          status: "pending",
        };
        commands = [...commands, queued];
        return Promise.resolve(queued);
      },
      snapshot: () => Promise.resolve({ commands }),
    },
    writer: {
      rows: () => Promise.resolve(rows),
      upsert: (_collection: string, added: unknown[]) => {
        rows = [...rows, ...added];
        return Promise.resolve();
      },
    },
  };
  device.workspace = {
    dataVersion: 0,
    online,
    runtime: {
      context: () => stores,
      localDataChanged: () => undefined,
      refreshCounts: () => Promise.resolve(),
      syncNow: () => Promise.resolve(),
    },
    stores,
  };
}

beforeEach(() => {
  device.workspace = null;
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ customers: [ana] });
  api.findPossibleDuplicates.mockResolvedValue({ matches: [] });
  api.create.mockResolvedValue({ customer: ana });
});

afterEach(cleanup);

describe("Clientes: a busca não desmente o cadastro", () => {
  it("buscar Nada e cadastrar Bia pelo botão da busca limpa a busca e mostra a lista inteira", async () => {
    const user = renderPage();
    await search(user, "Nada");
    await open(user, "Cadastrar cliente");
    await fill(user, { name: "Bia", phone: "21988887777" });
    await save(user);

    const notice = await screen.findByText("Cliente “Bia” cadastrado.");
    await expectWholeList();
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement?.contains(notice)).toBe(true);
    });
  });

  it("vale para o cadastro feito por Novo cliente", async () => {
    const user = renderPage();
    await search(user, "Nada");
    await open(user, "Novo cliente");
    await fill(user, { name: "Bia", phone: "21988887777" });
    await save(user);

    await screen.findByText("Cliente “Bia” cadastrado.");
    await expectWholeList();
  });

  it("vale para o cadastro feito por Cadastrar outro", async () => {
    const user = renderPage();
    await open(user, "Novo cliente");
    await fill(user, { name: "Bia", phone: "21988887777" });
    await save(user);
    await screen.findByText("Cliente “Bia” cadastrado.");

    await search(user, "Nada");
    await open(user, "Cadastrar outro");
    await fill(user, { name: "Caio", phone: "21977776666" });
    await save(user);

    await screen.findByText("Cliente “Caio” cadastrado.");
    await expectWholeList();
  });

  it.each([
    [
      "o telefone buscado, com pontuação",
      "(21) 98888-7777",
      { name: "Bia", phone: "21988887777" },
    ],
    [
      "o e-mail buscado, sem diferenciar maiúsculas",
      "BIA@exemplo",
      { email: "bia@exemplo.com", name: "Bia" },
    ],
    [
      "o nome buscado, sem diferenciar acentos",
      "joao",
      { name: "João", phone: "21988887777" },
    ],
  ])("a busca fica quando acha o cadastro: %s", async (_case, query, typed) => {
    const user = renderPage();
    await search(user, query);
    await open(user, "Novo cliente");
    await fill(user, typed);
    await save(user);

    await screen.findByText(`Cliente “${typed.name}” cadastrado.`);
    expect(searchBox().value).toBe(query);
  });

  it("acha pelo que foi salvo, sem os espaços das pontas", async () => {
    const user = renderPage();
    await search(user, "Bia Souza");
    await open(user, "Novo cliente");
    await fill(user, { name: "  Bia Souza  ", phone: "21988887777" });
    await save(user);

    await screen.findByText("Cliente “Bia Souza” cadastrado.");
    expect(searchBox().value).toBe("Bia Souza");
  });

  it("não espera a releitura da lista: a busca que acha o cadastro fica", async () => {
    const user = renderPage();
    await search(user, "Bia");
    await open(user, "Cadastrar cliente");
    await fill(user, { phone: "21988887777" });
    api.list.mockReturnValue(new Promise(() => undefined));
    await save(user);

    await screen.findByText("Cliente “Bia” cadastrado.");
    expect(searchBox().value).toBe("Bia");
  });

  it.each([
    [
      "sem conexão",
      false,
      "Salvo neste aparelho. Envia quando a conexão voltar.",
    ],
    ["com a cópia do aparelho e conexão", true, "Cliente “Bia” cadastrado."],
  ])("%s, a mesma regra limpa a busca", async (_case, online, said) => {
    useDeviceCopy(online);
    const user = renderPage();
    await search(user, "Nada");
    await open(user, "Cadastrar cliente");
    await fill(user, { name: "Bia", phone: "21988887777" });
    await save(user);

    await screen.findByText(said);
    await expectWholeList();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("sem conexão, a busca que acha o cadastro fica", async () => {
    useDeviceCopy(false);
    const user = renderPage();
    await search(user, "98888");
    await open(user, "Cadastrar cliente");
    await fill(user, { name: "Bia", phone: "21988887777" });
    await save(user);

    await screen.findByText(
      "Salvo neste aparelho. Envia quando a conexão voltar."
    );
    expect(searchBox().value).toBe("98888");
  });

  it("editar um cliente não mexe na busca, mesmo que ela deixe de achá-lo", async () => {
    api.update.mockResolvedValue({
      changed: true,
      customer: { ...ana, name: "Zulmira", version: 2 },
    });
    const user = renderPage();
    await search(user, "Ana");
    await user.click(screen.getByRole("button", { name: EDIT_ANA }));
    await screen.findByRole("dialog", { name: "Editar cliente" });
    await fill(user, { name: "Zulmira" });
    await save(user, "Salvar alterações");

    await screen.findByText("Cliente “Zulmira” atualizado.");
    expect(searchBox().value).toBe("Ana");
  });

  it("envio que falha não mexe na busca", async () => {
    api.create.mockRejectedValue(new Error("falhou"));
    const user = renderPage();
    await search(user, "Nada");
    await open(user, "Cadastrar cliente");
    await fill(user, { name: "Bia", phone: "21988887777" });
    await user.click(screen.getByRole("button", { name: "Cadastrar cliente" }));

    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(searchBox().value).toBe("Nada");
  });
});
