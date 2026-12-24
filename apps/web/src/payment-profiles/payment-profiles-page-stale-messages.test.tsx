// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTLEMENT_RULE_TEXT } from "./payment-profile-draft";

const server = vi.hoisted(() => ({
  archive: vi.fn(),
  create: vi.fn(),
  list: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
  workerAnswers: () => Promise.resolve(true),
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({ organizationId: "org-a" }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: { paymentProfile: server },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));

const { PaymentProfilesPage, SAVE_NOT_CONFIRMED_TEXT } = await import(
  "./payment-profiles-page"
);

const AT = "2026-10-30T12:00:00.000Z";
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;
const NAME_FIELD = "Nome da forma de receber";
const NEW_PROFILE = { name: "Nova forma de receber" };
const CREATE = { name: "Criar forma de receber" };
const CREATE_ANYWAY = { name: "Criar mesmo assim" };
const DUPLICATE =
  "Já existe uma forma de receber chamada “Link de pagamento” na lista.";
const ANY_DUPLICATE = /Já existe uma forma de receber/;
const ARCHIVED_NOTICE = "Forma de receber “Maquininha” arquivada.";
const CREATED_NOTICE = "Forma de receber “Boleto” criada.";

const MAQUININHA: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: AT,
  id: "0199c2d0-0000-7000-8000-000000000001",
  name: "Maquininha",
  organizationId: "org-a",
  rules: [
    {
      anticipationFee: NO_FEE,
      expectedSettlementDays: 1,
      id: "0199c2d0-0000-7000-8000-000000000002",
      installmentPlan: null,
      installments: null,
      method: "pix",
      processingFee: NO_FEE,
    },
  ],
  status: "active",
  updatedAt: AT,
  version: 1,
};
const LINK: PaymentProfileReadModel = {
  ...MAQUININHA,
  id: "0199c2d0-0000-7000-8000-000000000003",
  name: "Link de pagamento",
};

const noAnswer = () => new TypeError("Failed to fetch");

async function openNewWithName(name: string) {
  fireEvent.click(await screen.findByRole("button", NEW_PROFILE));
  const field = await screen.findByLabelText(NAME_FIELD);
  fireEvent.change(field, { target: { value: name } });
  return field;
}

beforeEach(() => {
  for (const mock of Object.values(server)) {
    mock.mockReset();
  }
  server.list.mockResolvedValue({ profiles: [] });
});
afterEach(cleanup);

describe("Formas de receber: o que já foi dito sai quando deixa de valer", {
  timeout: 20_000,
}, () => {
  it("corrigir o campo de uma regra tira o erro dele", async () => {
    render(<PaymentProfilesPage />);
    await openNewWithName("Boleto");
    const days = screen.getByLabelText("Cai na conta em quantos dias");
    fireEvent.change(days, { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", CREATE));
    expect(await screen.findByText(SETTLEMENT_RULE_TEXT)).toBeTruthy();

    fireEvent.change(days, { target: { value: "2" } });

    expect(screen.queryByText(SETTLEMENT_RULE_TEXT)).toBeNull();
  });

  it("mudar o nome depois do aviso de repetida volta ao botão Criar", async () => {
    server.list
      .mockResolvedValueOnce({ profiles: [] })
      .mockResolvedValue({ profiles: [LINK] });
    server.create.mockRejectedValueOnce(noAnswer());
    render(<PaymentProfilesPage />);
    const name = await openNewWithName("Link de pagamento");
    fireEvent.click(screen.getByRole("button", CREATE));
    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    await screen.findByText("Link de pagamento", { selector: "p" });
    fireEvent.click(screen.getByRole("button", CREATE));
    expect(await screen.findByText(DUPLICATE)).toBeTruthy();

    fireEvent.change(name, { target: { value: "Link novo" } });

    expect(screen.getByRole("button", CREATE)).toBeTruthy();
    expect(screen.queryByRole("button", CREATE_ANYWAY)).toBeNull();
    expect(screen.queryByText(ANY_DUPLICATE)).toBeNull();
  });

  it("Cancelar depois de um salvar sem resposta tira a dúvida da tela", async () => {
    server.create.mockRejectedValueOnce(noAnswer());
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await openNewWithName("Boleto");
    fireEvent.click(screen.getByRole("button", CREATE));
    expect(await screen.findByText(SAVE_NOT_CONFIRMED_TEXT)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await user.click(screen.getByRole("button", { name: "Descartar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(SAVE_NOT_CONFIRMED_TEXT)).toBeNull();
  });

  it("abrir Nova apaga o aviso anterior: ao fechar, o foco volta para o botão", async () => {
    server.list.mockResolvedValue({ profiles: [MAQUININHA] });
    server.archive.mockResolvedValue({
      changed: true,
      profile: { ...MAQUININHA, archivedAt: AT, status: "archived" },
    });
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Maquininha" })
    );
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Arquivar forma de receber Maquininha",
      })
    );
    expect(await screen.findByText(ARCHIVED_NOTICE)).toBeTruthy();

    const opener = screen.getByRole("button", NEW_PROFILE);
    await user.click(opener);
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(ARCHIVED_NOTICE)).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("depois de criar, o foco vai para o aviso do que foi salvo", async () => {
    server.create.mockResolvedValue({});
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await user.click(await screen.findByRole("button", NEW_PROFILE));
    fireEvent.change(await screen.findByLabelText(NAME_FIELD), {
      target: { value: "Boleto" },
    });

    await user.click(screen.getByRole("button", CREATE));

    const notice = await screen.findByText(CREATED_NOTICE);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(notice.closest('[role="group"]'))
    );
  });
});
