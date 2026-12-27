// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { hasUnsentWork } from "../lib/unsent-work";
import { CustomersPage } from "./customers-page";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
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
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;
const EDIT_ANA = /Editar Ana Lima/;
const EDIT_ABEL = /Editar Abel Dias/;
const EDIT_ANA_RENAMED = /Editar Ana Lima Prado/;
const ARCHIVED_ABEL = "Cliente “Abel Dias” arquivado.";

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

async function openNew(user: User) {
  await user.click(await screen.findByRole("button", { name: "Novo cliente" }));
  await screen.findByRole("dialog", { name: "Novo cliente" });
}

async function openEdit(user: User, name: RegExp = EDIT_ANA) {
  await user.click(await screen.findByRole("button", { name }));
  await screen.findByRole("dialog", { name: "Editar cliente" });
}

const gone = () =>
  waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

async function pressEscape(user: User) {
  await user.keyboard("{Escape}");
  await gone();
}

async function goToArchivedAndBack(user: User) {
  const reads = api.list.mock.calls.length;
  await user.click(screen.getByRole("tab", { name: "Arquivados" }));
  await waitFor(() => expect(api.list).toHaveBeenCalledTimes(reads + 1));
  await user.click(screen.getByRole("tab", { name: "Ativos" }));
  await waitFor(() => expect(api.list).toHaveBeenCalledTimes(reads + 2));
}

const save = () => screen.getByRole("button", { name: "Salvar alterações" });

const conflict = () =>
  Object.assign(new Error("customer_version_conflict"), {
    code: "CONFLICT",
    data: { reason: "customer_version_conflict" },
    status: 409,
  });

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  active = [ana, abel];
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({ customers: status === "active" ? active : [] })
  );
});

afterEach(cleanup);

describe("o rascunho de cliente através da troca de aba", () => {
  it("o cliente novo fechado por Esc volta com o que foi digitado", async () => {
    const user = renderPage();
    await openNew(user);
    await user.type(field(NAME_LABEL), "Bia");
    await pressEscape(user);

    await goToArchivedAndBack(user);
    await openNew(user);

    expect(field(NAME_LABEL).value).toBe("Bia");
    expect(hasUnsentWork()).toBe(true);
  });

  it("a edição fechada por Fechar volta com o que foi digitado", async () => {
    const user = renderPage();
    await openEdit(user);
    await user.type(field(NAME_LABEL), " Souza");
    await user.click(screen.getByRole("button", { name: "Fechar" }));
    await gone();

    await goToArchivedAndBack(user);
    await openEdit(user);

    expect(field(NAME_LABEL).value).toBe("Ana Lima Souza");
  });

  it("depois da troca, outro cliente abre com o próprio cadastro", async () => {
    const user = renderPage();
    await openEdit(user);
    await user.type(field(NAME_LABEL), " Souza");
    await pressEscape(user);

    await goToArchivedAndBack(user);
    await openEdit(user, EDIT_ABEL);

    expect(field(NAME_LABEL).value).toBe("Abel Dias");
    expect(field(PHONE_LABEL).value).toBe("11900000002");
  });

  it("Cancelar e depois trocar de aba não traz o que foi descartado", async () => {
    const user = renderPage();
    await openNew(user);
    await user.type(field(NAME_LABEL), "Bia");
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await gone();

    await goToArchivedAndBack(user);
    await openNew(user);

    expect(field(NAME_LABEL).value).toBe("");
    expect(hasUnsentWork()).toBe(false);
  });

  it("edição aberta sem digitar não é rascunho: depois da troca abre o cadastro como está agora", async () => {
    const user = renderPage();
    await openEdit(user);
    await pressEscape(user);
    active = [{ ...ana, name: "Ana Lima Prado", version: 4 }, abel];

    await goToArchivedAndBack(user);
    await openEdit(user, EDIT_ANA_RENAMED);

    expect(field(NAME_LABEL).value).toBe("Ana Lima Prado");
  });

  it("a edição reaberta salva com a versão em que o formulário abriu, e o conflito é dito", async () => {
    api.update.mockRejectedValue(conflict());
    const user = renderPage();
    await openEdit(user);
    await user.type(field(NAME_LABEL), " Souza");
    await pressEscape(user);
    active = [{ ...ana, version: 5 }, abel];

    await goToArchivedAndBack(user);
    await openEdit(user);
    await user.click(save());

    expect((await screen.findByRole("alert")).textContent).toContain(
      "O que você digitou foi mantido; confira e salve de novo."
    );
    expect(api.update.mock.calls[0]?.[0]).toMatchObject({
      expectedVersion: 3,
      name: "Ana Lima Souza",
    });
  });

  it("depois de um conflito, a troca de aba não passa por cima de uma mudança que a pessoa não viu", async () => {
    api.update.mockRejectedValue(conflict());
    const user = renderPage();
    await openEdit(user);
    await user.type(field(NAME_LABEL), " Souza");
    active = [{ ...ana, version: 5 }, abel];
    await user.click(save());
    await screen.findByRole("alert");
    await waitFor(() => expect(save().hasAttribute("disabled")).toBe(false));
    await pressEscape(user);
    active = [{ ...ana, version: 6 }, abel];

    await goToArchivedAndBack(user);
    await openEdit(user);
    await user.click(save());
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(save().hasAttribute("disabled")).toBe(false));
    await user.click(save());
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(3));

    const sent = api.update.mock.calls.map((call) => call[0].expectedVersion);
    expect(sent).toEqual([3, 3, 6]);
  });

  it("a frase de resultado da aba anterior sai na troca, e o que foi digitado fica", async () => {
    api.archive.mockResolvedValue({
      customer: { ...abel, status: "archived" },
    });
    const user = renderPage();
    await openNew(user);
    await user.type(field(NAME_LABEL), "Bia");
    await pressEscape(user);
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Abel Dias" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
    await screen.findByText(ARCHIVED_ABEL);

    await goToArchivedAndBack(user);

    expect(screen.queryByText(ARCHIVED_ABEL)).toBeNull();
    await openNew(user);
    expect(field(NAME_LABEL).value).toBe("Bia");
  });
});
