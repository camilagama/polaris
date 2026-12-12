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

const server = vi.hoisted(() => ({
  archive: vi.fn(),
  create: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
  workerAnswers: () => Promise.resolve(true),
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    paymentProfile: {
      archive: server.archive,
      create: server.create,
      list: server.list,
      restore: server.restore,
      update: server.update,
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { PaymentProfilesPage } = await import("./payment-profiles-page");

const AT = "2026-10-30T12:00:00.000Z";
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;
const CONFLICT = { code: "CONFLICT" };
const UPDATED_TEXT = "A lista foi atualizada.";
const NOT_READ_TEXT =
  "Esta forma de receber foi alterada em outro lugar. Atualize a lista e tente novamente.";
const NAME_FIELD = "Nome da forma de receber";
const SAVE = { name: "Salvar alterações" };

function profile(
  overrides: Partial<PaymentProfileReadModel> = {}
): PaymentProfileReadModel {
  return {
    archivedAt: null,
    createdAt: AT,
    id: "0199c2d0-0000-7000-8000-000000000001",
    name: "Maquininha",
    organizationId: "0199c2d0-0000-7000-8000-00000000a001",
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
    ...overrides,
  };
}

const listOf = (...profiles: PaymentProfileReadModel[]) => ({ profiles });

async function openEdit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Maquininha" })
  );
  await user.click(
    await screen.findByRole("menuitem", {
      name: "Editar forma de receber Maquininha",
    })
  );
  return (await screen.findByLabelText(NAME_FIELD)) as HTMLInputElement;
}

describe("Formas de receber só diz que a lista foi atualizada quando a releitura concluiu", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
  });
  afterEach(cleanup);

  it("salvar recusado por conflito com a releitura rejeitada pede para atualizar a lista", async () => {
    const user = userEvent.setup();
    server.list
      .mockResolvedValueOnce(listOf(profile()))
      .mockRejectedValueOnce({ code: "INTERNAL_SERVER_ERROR" });
    server.update.mockRejectedValueOnce(CONFLICT);
    render(<PaymentProfilesPage />);
    const field = await openEdit(user);
    fireEvent.change(field, { target: { value: "Maquininha da loja" } });
    fireEvent.click(screen.getByRole("button", SAVE));

    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(NOT_READ_TEXT)).toBeTruthy();
    expect(screen.queryByText(new RegExp(UPDATED_TEXT))).toBeNull();
    expect((screen.getByLabelText(NAME_FIELD) as HTMLInputElement).value).toBe(
      "Maquininha da loja"
    );
  });

  it("arquivar recusado por conflito com a releitura rejeitada pede para atualizar a lista", async () => {
    const user = userEvent.setup();
    server.list
      .mockResolvedValueOnce(listOf(profile()))
      .mockRejectedValueOnce({ code: "INTERNAL_SERVER_ERROR" });
    server.archive.mockRejectedValueOnce(CONFLICT);
    render(<PaymentProfilesPage />);
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Maquininha" })
    );
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Arquivar forma de receber Maquininha",
      })
    );

    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(NOT_READ_TEXT)).toBeTruthy();
    expect(screen.queryByText(new RegExp(UPDATED_TEXT))).toBeNull();
  });

  it("restaurar recusado por conflito com a releitura rejeitada pede para atualizar a lista", async () => {
    const user = userEvent.setup();
    const archived = profile({ archivedAt: AT, status: "archived" });
    server.list
      .mockResolvedValueOnce(listOf(archived))
      .mockRejectedValueOnce({ code: "INTERNAL_SERVER_ERROR" });
    server.restore.mockRejectedValueOnce(CONFLICT);
    render(<PaymentProfilesPage />);
    await user.click(
      await screen.findByRole("checkbox", { name: "Incluir arquivados" })
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Restaurar forma de receber Maquininha",
      })
    );

    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(NOT_READ_TEXT)).toBeTruthy();
    expect(screen.queryByText(new RegExp(UPDATED_TEXT))).toBeNull();
  });
});
