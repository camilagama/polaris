// @vitest-environment happy-dom
import type { CustomerReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CustomersPage } from "./customers-page";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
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
  useLocalWorkspace: () => null,
}));

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const customer = (n: number, name: string): CustomerReadModel => ({
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: null,
  id: `0199c2d0-0000-7000-8000-00000000007${n}`,
  name,
  notes: null,
  organizationId: ORGANIZATION.id,
  phone: `1190000000${n}`,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});

const mariaSilva = customer(1, "Maria de Souza Silva");
const mariaSouza = customer(2, "Maria Souza");

const EDIT_SILVA = /Editar Maria de Souza Silva/;
const EDIT_SOUZA = /Editar Maria Souza/;
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;

function renderPage() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

const searchBox = () =>
  screen.getByLabelText("Buscar cliente") as HTMLInputElement;

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
  api.list.mockResolvedValue({ customers: [mariaSilva, mariaSouza] });
  api.findPossibleDuplicates.mockResolvedValue({ matches: [] });
});

afterEach(cleanup);

describe("Clientes: busca por palavras em qualquer ordem", () => {
  it.each(["maria silva", "silva maria"])(
    "AC-1: %j mostra Maria de Souza Silva e não mostra Maria Souza",
    async (query) => {
      const user = renderPage();
      await screen.findByRole("button", { name: EDIT_SOUZA });
      await user.type(searchBox(), query);

      await waitFor(() =>
        expect(screen.queryByRole("button", { name: EDIT_SOUZA })).toBeNull()
      );
      expect(screen.getByRole("button", { name: EDIT_SILVA })).toBeTruthy();
    }
  );

  it("depois de cadastrar, a busca em outra ordem que acha o cliente salvo fica", async () => {
    api.list.mockResolvedValue({ customers: [mariaSouza] });
    api.create.mockResolvedValue({ customer: mariaSilva });
    const user = renderPage();
    await screen.findByRole("button", { name: EDIT_SOUZA });
    await user.type(searchBox(), "silva maria");
    await user.click(
      await screen.findByRole("button", { name: "Novo cliente" })
    );
    await screen.findByRole("dialog", { name: "Novo cliente" });
    await user.type(screen.getByLabelText(NAME_LABEL), mariaSilva.name);
    await user.type(screen.getByLabelText(PHONE_LABEL), "11900000001");
    await user.click(screen.getByRole("button", { name: "Cadastrar cliente" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await screen.findByText(`Cliente “${mariaSilva.name}” cadastrado.`);
    expect(searchBox().value).toBe("silva maria");
  });
});
