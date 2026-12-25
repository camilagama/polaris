// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { NAME_REQUIRED_TEXT } from "./customers-model";
import { CustomersPage } from "./customers-page";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  findPossibleDuplicates: vi.fn(),
  list: vi.fn(),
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
const NAME_LABEL = /^Nome/;
const PHONE_LABEL = /^Telefone/;

async function openForm() {
  const user = userEvent.setup();
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <CustomersPage />
    </StaticOrganizationProvider>
  );
  await user.click(await screen.findByRole("button", { name: "Novo cliente" }));
  await screen.findByRole("dialog");
  await user.type(screen.getByLabelText(PHONE_LABEL), "11900000001");
  return user;
}

const save = () => screen.getByRole("button", { name: "Cadastrar cliente" });

beforeEach(() => {
  api.list.mockReset();
  api.list.mockResolvedValue({ customers: [] });
  api.create.mockReset();
  api.create.mockResolvedValue({ customer: {} });
  api.findPossibleDuplicates.mockReset();
  api.findPossibleDuplicates.mockResolvedValue({ matches: [] });
});

afterEach(cleanup);

describe("Cadastro de cliente sem nome", () => {
  it("diz que falta o nome, leva o foco a ele e não chama o servidor", async () => {
    const user = await openForm();

    await user.click(save());

    expect(await screen.findByText(NAME_REQUIRED_TEXT)).toBeTruthy();
    const name = screen.getByLabelText(NAME_LABEL);
    await waitFor(() => expect(document.activeElement).toBe(name));
    expect(api.findPossibleDuplicates).not.toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("não deixa o navegador enviar o formulário e recarregar a página", async () => {
    const user = await openForm();
    const prevented: boolean[] = [];
    const listen = (event: Event) => prevented.push(event.defaultPrevented);
    document.addEventListener("submit", listen);

    await user.click(save());
    document.removeEventListener("submit", listen);

    expect(prevented).toEqual([true]);
  });

  it("trata um nome só de espaços como nome que falta", async () => {
    const user = await openForm();
    await user.type(screen.getByLabelText(NAME_LABEL), "   ");

    await user.click(save());

    expect(await screen.findByText(NAME_REQUIRED_TEXT)).toBeTruthy();
    expect(api.findPossibleDuplicates).not.toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("tira o aviso assim que o nome é digitado", async () => {
    const user = await openForm();
    await user.click(save());
    await screen.findByText(NAME_REQUIRED_TEXT);

    await user.type(screen.getByLabelText(NAME_LABEL), "Bia");

    expect(screen.queryByText(NAME_REQUIRED_TEXT)).toBeNull();
  });
});
