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
}));

/** The copy of this device without a connection; null is the screen that reads from the server. */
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

const oldCustomer: CustomerReadModel = {
  ...ana,
  archivedAt: "2026-10-14T12:00:00.000Z",
  id: "0199c2d0-0000-7000-8000-000000000072",
  name: "Carlos Antigo",
  phone: "11900000009",
  status: "archived",
};

const CREATE = { name: "Cadastrar cliente" };
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const EMAIL_LABEL = /^E-mail/;
const NEW_DIALOG = { name: "Novo cliente" };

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
  phone: field(PHONE_LABEL).value,
});

async function search(user: User, text: string) {
  const box = await screen.findByLabelText("Buscar cliente");
  await user.clear(box);
  await user.type(box, text);
}

const createButton = () => screen.getByRole("button", CREATE);

async function openFromSearch(user: User, text: string) {
  await search(user, text);
  await user.click(await screen.findByRole("button", CREATE));
  await screen.findByRole("dialog", NEW_DIALOG);
}

const gone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function pressEscape(user: User) {
  await user.keyboard("{Escape}");
  await gone();
}

/** The submit of the form has the same name as the button of the search, which is out of the tree while it is open. */
async function submit(user: User) {
  await user.click(screen.getByRole("button", CREATE));
}

beforeEach(() => {
  device.workspace = null;
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({
      customers: status === "active" ? [ana] : [oldCustomer],
    })
  );
  api.findPossibleDuplicates.mockResolvedValue({ matches: [] });
  api.create.mockResolvedValue({ customer: ana });
});

afterEach(cleanup);

describe("Clientes: busca sem resultado oferece Cadastrar cliente", () => {
  it("mostra a frase e o botão na aba Ativos, e o botão some quando há resultado", async () => {
    const user = renderPage();
    await search(user, "zzz");

    expect(screen.getByText("Nenhum cliente com “zzz”.")).toBeTruthy();
    expect(createButton()).toBeTruthy();

    await search(user, "Ana");
    expect(screen.queryByRole("button", CREATE)).toBeNull();
  });

  it("na aba Arquivados fica só a frase", async () => {
    const user = renderPage();
    await search(user, "zzz");
    await user.click(screen.getByRole("tab", { name: "Arquivados" }));
    await screen.findByRole("heading", { name: "Clientes arquivados" });

    expect(await screen.findByText("Nenhum cliente com “zzz”.")).toBeTruthy();
    expect(screen.queryByRole("button", CREATE)).toBeNull();
  });

  it("loja sem cliente continua como hoje, mesmo com texto na busca", async () => {
    api.list.mockResolvedValue({ customers: [] });
    const user = renderPage();
    await search(user, "zzz");

    expect(await screen.findByText("Nenhum cliente ainda.")).toBeTruthy();
    expect(screen.queryByRole("button", CREATE)).toBeNull();
  });

  it.each([
    ["nome", "  Bia Souza ", { email: "", name: "Bia Souza", phone: "" }],
    [
      "telefone",
      "(21) 98888-7777",
      { email: "", name: "", phone: "(21) 98888-7777" },
    ],
    [
      "e-mail",
      "bia@exemplo.com",
      { email: "bia@exemplo.com", name: "", phone: "" },
    ],
  ])("o %s buscado chega no seu campo", async (_kind, typed, expected) => {
    const user = renderPage();
    await openFromSearch(user, typed);

    expect(values()).toEqual(expected);
  });

  it("o rascunho com algo digitado pela pessoa sobrevive ao toque no botão", async () => {
    const user = renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Novo cliente" })
    );
    await screen.findByRole("dialog", NEW_DIALOG);
    await user.type(field(NAME_LABEL), "Duda");
    await pressEscape(user);

    await openFromSearch(user, "Bia");

    expect(values()).toEqual({ email: "", name: "Duda", phone: "" });
  });

  it("o que a pessoa completou num formulário aberto pela busca volta, também no Novo cliente", async () => {
    const user = renderPage();
    await openFromSearch(user, "Bia");
    await user.type(field(PHONE_LABEL), "21988887777");
    expect(hasUnsentWork()).toBe(true);
    await pressEscape(user);

    await openFromSearch(user, "Caio");
    expect(values()).toEqual({
      email: "",
      name: "Bia",
      phone: "21988887777",
    });
    await pressEscape(user);

    await user.click(screen.getByRole("button", { name: "Novo cliente" }));
    await screen.findByRole("dialog", NEW_DIALOG);
    expect(field(NAME_LABEL).value).toBe("Bia");
  });

  it("aberto pela busca e fechado sem mexer não vira rascunho: a busca seguinte traz o texto novo", async () => {
    const user = renderPage();
    await openFromSearch(user, "Ana Paula");
    expect(hasUnsentWork()).toBe(false);
    await pressEscape(user);
    expect(hasUnsentWork()).toBe(false);

    await openFromSearch(user, "Bia");
    expect(values()).toEqual({ email: "", name: "Bia", phone: "" });
    await pressEscape(user);

    await user.click(screen.getByRole("button", { name: "Novo cliente" }));
    await screen.findByRole("dialog", NEW_DIALOG);
    expect(values()).toEqual({ email: "", name: "", phone: "" });
    expect(hasUnsentWork()).toBe(false);
  });

  it("o preenchimento da busca apagado não é rascunho: a busca seguinte traz o texto novo", async () => {
    const user = renderPage();
    await openFromSearch(user, "Bia");
    await user.clear(field(NAME_LABEL));
    expect(hasUnsentWork()).toBe(false);
    await pressEscape(user);

    await openFromSearch(user, "Caio");

    expect(values()).toEqual({ email: "", name: "Caio", phone: "" });
  });

  it("depois de Cancelar nada da busca sobra, nem no Novo cliente", async () => {
    const user = renderPage();
    await openFromSearch(user, "Bia");
    await user.type(field(PHONE_LABEL), "21988887777");
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await gone();

    await waitFor(() => expect(hasUnsentWork()).toBe(false));
    await user.click(screen.getByRole("button", { name: "Novo cliente" }));
    await screen.findByRole("dialog", NEW_DIALOG);
    expect(values()).toEqual({ email: "", name: "", phone: "" });
  });

  it("ao cancelar, o foco volta ao botão da busca", async () => {
    const user = renderPage();
    await openFromSearch(user, "Bia");
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await gone();

    await waitFor(() => expect(document.activeElement).toBe(createButton()));
  });

  it("ao fechar com Esc, o foco volta ao botão da busca", async () => {
    const user = renderPage();
    await openFromSearch(user, "Bia");
    await pressEscape(user);

    await waitFor(() => expect(document.activeElement).toBe(createButton()));
  });

  it("depois de salvar, o foco vai ao aviso e a lista segue filtrada pela busca", async () => {
    const user = renderPage();
    await openFromSearch(user, "Bia");
    await user.type(field(PHONE_LABEL), "21988887777");
    await submit(user);
    await gone();

    const notice = await screen.findByText("Cliente “Bia” cadastrado.");
    // the body also contains the notice: the focus has to be somewhere else, on what holds it
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement?.contains(notice)).toBe(true);
    });
    expect(api.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Bia", phone: "21988887777" })
    );
    expect(
      (screen.getByLabelText("Buscar cliente") as HTMLInputElement).value
    ).toBe("Bia");
    expect(await screen.findByText("Nenhum cliente com “Bia”.")).toBeTruthy();
    expect(hasUnsentWork()).toBe(false);
  });

  it("o aviso de cliente parecido aparece como em Novo cliente, inclusive para um arquivado", async () => {
    api.findPossibleDuplicates.mockResolvedValue({
      matches: [{ customer: oldCustomer, matchedBy: ["phone"] }],
    });
    const user = renderPage();
    await openFromSearch(user, "11900000009");
    await user.type(field(NAME_LABEL), "Carlos");
    await submit(user);

    expect(
      await screen.findByRole("heading", { name: "Já existe cliente parecido" })
    ).toBeTruthy();
    expect(screen.getByText("Carlos Antigo")).toBeTruthy();
    expect(screen.getByText("Arquivado")).toBeTruthy();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("fica desabilitado enquanto uma ação está em andamento, como Novo cliente", async () => {
    api.archive.mockReturnValue(new Promise(() => undefined));
    const user = renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Ana Lima" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
    await search(user, "zzz");

    expect((createButton() as HTMLButtonElement).disabled).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Novo cliente",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
  });

  it("sem conexão funciona, como Novo cliente: abre preenchido e guarda no aparelho", async () => {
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
      online: false,
      runtime: {
        context: () => stores,
        localDataChanged: () => undefined,
        refreshCounts: () => Promise.resolve(),
        syncNow: () => Promise.resolve(),
      },
      stores,
    };
    const user = renderPage();
    await openFromSearch(user, "bia@exemplo.com");
    expect(values()).toEqual({
      email: "bia@exemplo.com",
      name: "",
      phone: "",
    });
    await user.type(field(NAME_LABEL), "Bia");
    await submit(user);
    await gone();

    expect(
      await screen.findByText(
        "Salvo neste aparelho. Envia quando a conexão voltar."
      )
    ).toBeTruthy();
    expect(commands).toHaveLength(1);
  });
});
