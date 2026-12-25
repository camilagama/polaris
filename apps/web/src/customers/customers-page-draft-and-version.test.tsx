// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { hasUnsentWork } from "../lib/unsent-work";
import { CustomersPage } from "./customers-page";

const api = vi.hoisted(() => ({
  archive: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
}));
const connection = vi.hoisted(() => ({
  onReturn: { current: (): void => undefined },
  workerAnswers: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { customer: api } }));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: (onReturn: () => void) => {
    connection.onReturn.current = onReturn;
    return true;
  },
  workerAnswers: connection.workerAnswers,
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
const HEADING = "Já existe cliente parecido";

function renderPage() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

async function openEdit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: EDIT_ANA }));
  await screen.findByRole("dialog", { name: "Editar cliente" });
}

const save = () => screen.getByRole("button", { name: "Salvar alterações" });

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ customers: [ana] });
  connection.workerAnswers.mockReset();
  connection.workerAnswers.mockResolvedValue(true);
});

afterEach(cleanup);

describe("o rascunho e a versão do cliente", () => {
  it("mudar o telefone tira o quadro de parecidos, que já não vale", async () => {
    api.findPossibleDuplicates.mockResolvedValue({
      matches: [{ customer: ana, matchedBy: ["phone"] }],
    });
    const user = renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Novo cliente" })
    );
    await screen.findByRole("dialog");
    await user.type(screen.getByLabelText(NAME_LABEL), "Bia");
    await user.type(screen.getByLabelText(PHONE_LABEL), "11900000001");
    await user.click(screen.getByRole("button", { name: "Cadastrar cliente" }));
    await screen.findByText(HEADING);

    await user.type(screen.getByLabelText(PHONE_LABEL), "9");

    expect(screen.queryByText(HEADING)).toBeNull();
  });

  it("depois de um conflito, salva com a versão do cliente editado, não com a da primeira linha", async () => {
    api.list
      .mockResolvedValueOnce({ customers: [abel, ana] })
      .mockResolvedValue({ customers: [abel, { ...ana, version: 5 }] });
    api.update
      .mockRejectedValueOnce(
        Object.assign(new Error("customer_version_conflict"), {
          code: "CONFLICT",
          data: { reason: "customer_version_conflict" },
          status: 409,
        })
      )
      .mockResolvedValue({ changed: true, customer: ana });
    const user = renderPage();
    await openEdit(user);
    await user.click(save());
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(save().hasAttribute("disabled")).toBe(false));

    await user.click(save());

    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
    expect(api.update.mock.calls[1]?.[0]).toMatchObject({
      expectedVersion: 5,
      id: ana.id,
    });
  });

  it("salvar uma edição não oferece Cadastrar outro", async () => {
    api.update.mockResolvedValue({ changed: true, customer: ana });
    const user = renderPage();
    await openEdit(user);

    await user.click(save());

    expect(
      await screen.findByText("Cliente “Ana Lima” atualizado.")
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Cadastrar outro" })
    ).toBeNull();
  });

  it("arquivar o cliente com edição guardada descarta a edição, sem deixar trabalho por enviar", async () => {
    api.archive.mockResolvedValue({
      customer: { ...ana, status: "archived" },
    });
    api.list
      .mockResolvedValueOnce({ customers: [ana] })
      .mockResolvedValue({ customers: [] });
    const user = renderPage();
    await openEdit(user);
    await user.type(screen.getByLabelText(NAME_LABEL), " Souza");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(hasUnsentWork()).toBe(true);

    await user.click(
      screen.getByRole("button", { name: "Mais ações para Ana Lima" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));

    expect(
      await screen.findByText("Cliente “Ana Lima” arquivado.")
    ).toBeTruthy();
    expect(hasUnsentWork()).toBe(false);
  });

  it("a conexão que oscila durante a releitura não pede a lista em dobro", async () => {
    connection.workerAnswers.mockResolvedValue(false);
    api.archive.mockRejectedValue(new TypeError("Failed to fetch"));
    const user = renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Ana Lima" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
    await waitFor(() => expect(connection.workerAnswers).toHaveBeenCalled());
    await act(() => Promise.resolve());
    api.list.mockReturnValue(new Promise(() => undefined));

    await act(async () => connection.onReturn.current());
    await act(async () => connection.onReturn.current());

    expect(api.list).toHaveBeenCalledTimes(2);
  });
});
