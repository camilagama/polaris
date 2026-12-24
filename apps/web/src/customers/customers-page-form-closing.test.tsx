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
import { StaticOrganizationProvider } from "../lib/current-organization";
import { formatInstantDay } from "../lib/format";
import { CustomersPage } from "./customers-page";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({ orpcClient: { customer: api } }));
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
  createdAt: "2026-01-05T12:00:00.000Z",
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
const EDIT_ROW = /Editar Ana Lima/;

function renderPage() {
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  return userEvent.setup();
}

const newButton = () => screen.findByRole("button", { name: "Novo cliente" });

async function fillBia(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await newButton());
  await screen.findByRole("dialog");
  await user.type(screen.getByLabelText(NAME_LABEL), "Bia");
  await user.type(screen.getByLabelText(PHONE_LABEL), "11900000002");
}

beforeEach(() => {
  window.history.replaceState(null, "", "/customers");
  api.list.mockReset();
  api.list.mockResolvedValue({ customers: [ana] });
  api.update.mockReset();
  api.create.mockReset();
  api.create.mockResolvedValue({ customer: ana });
  api.findPossibleDuplicates.mockReset();
  api.findPossibleDuplicates.mockResolvedValue({ matches: [] });
});

afterEach(cleanup);

describe("Fechar o formulário de cliente", () => {
  it("um toque no véu não fecha o formulário", async () => {
    const user = renderPage();
    await fillBia(user);
    const veil = document.querySelector('[data-slot="dialog-overlay"]');

    await user.click(veil as HTMLElement);

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect((screen.getByLabelText(NAME_LABEL) as HTMLInputElement).value).toBe(
      "Bia"
    );
  });

  it("com o cadastro a caminho, Cancelar fica desligado e não joga fora o que foi digitado", async () => {
    let answer: (value: unknown) => void = () => undefined;
    api.create.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const user = renderPage();
    await fillBia(user);
    await user.click(screen.getByRole("button", { name: "Cadastrar cliente" }));
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    const cancel = screen.getByRole("button", { name: "Cancelar" });

    expect(cancel.hasAttribute("disabled")).toBe(true);
    await user.click(cancel);

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect((screen.getByLabelText(NAME_LABEL) as HTMLInputElement).value).toBe(
      "Bia"
    );
    answer({ customer: ana });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("depois de Cadastrar outro e Cancelar, o foco volta a Novo cliente", async () => {
    const user = renderPage();
    await fillBia(user);
    await user.click(screen.getByRole("button", { name: "Cadastrar cliente" }));
    await user.click(
      await screen.findByRole("button", { name: "Cadastrar outro" })
    );
    const dialog = await screen.findByRole("dialog");

    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));

    const button = await newButton();
    await waitFor(() => expect(document.activeElement).toBe(button));
  });

  it("a edição diz o dia da última atualização, não o do cadastro", async () => {
    const user = renderPage();

    await user.click(await screen.findByRole("button", { name: EDIT_ROW }));

    const dialog = await screen.findByRole("dialog", {
      name: "Editar cliente",
    });
    expect(dialog.textContent).toContain(
      `Atualizado em ${formatInstantDay(ana.updatedAt)}`
    );
  });

  it("depois de a lista ser lida de novo por um conflito, Cancelar devolve o foco à linha do cliente", async () => {
    api.update.mockRejectedValue(
      Object.assign(new Error("customer_version_conflict"), {
        code: "CONFLICT",
        data: { reason: "customer_version_conflict" },
        status: 409,
      })
    );
    let answerReread: (value: unknown) => void = () => undefined;
    api.list.mockResolvedValueOnce({ customers: [ana] }).mockReturnValueOnce(
      new Promise((resolve) => {
        answerReread = resolve;
      })
    );
    const user = renderPage();
    await user.click(await screen.findByRole("button", { name: EDIT_ROW }));
    await user.click(
      await screen.findByRole("button", { name: "Salvar alterações" })
    );
    // the row that opened the edit leaves the page while the list is read again
    await waitFor(() =>
      expect(document.querySelector("[data-row-open]")).toBeNull()
    );
    await act(async () => answerReread({ customers: [ana] }));
    const cancel = screen.getByRole("button", { name: "Cancelar" });
    await waitFor(() => expect(cancel.hasAttribute("disabled")).toBe(false));

    await user.click(cancel);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const row = screen.getByRole("button", { name: EDIT_ROW });
    await waitFor(() => expect(document.activeElement).toBe(row));
  });
});
