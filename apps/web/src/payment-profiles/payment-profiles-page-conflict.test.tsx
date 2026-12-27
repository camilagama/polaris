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
const FORBIDDEN = { code: "FORBIDDEN" };
const CHANGED_TEXT =
  "Esta forma de receber foi alterada em outro lugar. A lista foi atualizada.";
const EDIT_CHANGED_TEXT =
  "Esta forma de receber foi alterada em outro lugar. O que você digitou foi mantido; confira e salve de novo.";
const NAME_FIELD = "Nome da forma de receber";
const SAVE = { name: "Salvar alterações" };
const CREATE = { name: "Criar forma de receber" };
const NEW_PROFILE = { name: "Nova forma de receber" };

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

describe("Formas de receber diz o conflito de versão e relê a lista", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
  });
  afterEach(cleanup);

  it("K-1: salvar edição recusada por conflito relê a lista e mantém o formulário com o texto digitado", async () => {
    const user = userEvent.setup();
    server.list
      .mockResolvedValueOnce(listOf(profile()))
      .mockResolvedValueOnce(
        listOf(profile({ name: "Maquininha nova", version: 2 }))
      );
    server.update.mockRejectedValueOnce(CONFLICT);
    render(<PaymentProfilesPage />);
    const field = await openEdit(user);
    fireEvent.change(field, { target: { value: "Maquininha da loja" } });
    fireEvent.click(screen.getByRole("button", SAVE));

    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(EDIT_CHANGED_TEXT)).toBeTruthy();
    expect((screen.getByLabelText(NAME_FIELD) as HTMLInputElement).value).toBe(
      "Maquininha da loja"
    );
    expect(server.update).toHaveBeenCalledTimes(1);
  });

  it("K-2: salvar de novo manda a versão da linha relida e conclui", async () => {
    const user = userEvent.setup();
    server.list
      .mockResolvedValueOnce(listOf(profile()))
      .mockResolvedValueOnce(listOf(profile({ version: 2 })))
      .mockResolvedValue(
        listOf(profile({ name: "Maquininha da loja", version: 3 }))
      );
    server.update.mockRejectedValueOnce(CONFLICT).mockResolvedValueOnce({});
    render(<PaymentProfilesPage />);
    const field = await openEdit(user);
    fireEvent.change(field, { target: { value: "Maquininha da loja" } });
    fireEvent.click(screen.getByRole("button", SAVE));
    await screen.findByText(EDIT_CHANGED_TEXT);
    await waitFor(() =>
      expect(
        (screen.getByRole("button", SAVE) as HTMLButtonElement).disabled
      ).toBe(false)
    );

    fireEvent.click(screen.getByRole("button", SAVE));
    await waitFor(() => expect(server.update).toHaveBeenCalledTimes(2));
    expect(server.update.mock.calls[0]?.[0].expectedVersion).toBe(1);
    expect(server.update.mock.calls[1]?.[0]).toMatchObject({
      expectedVersion: 2,
      name: "Maquininha da loja",
    });
    await waitFor(() => expect(screen.queryByLabelText(NAME_FIELD)).toBeNull());
  });

  it("K-3: arquivar recusado por conflito relê a lista e mostra a frase nova", async () => {
    const user = userEvent.setup();
    server.list
      .mockResolvedValueOnce(listOf(profile()))
      .mockResolvedValueOnce(listOf(profile({ version: 2 })));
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
    expect(await screen.findByText(CHANGED_TEXT)).toBeTruthy();
  });

  it("K-3: restaurar recusado por conflito relê a lista e mostra a frase nova", async () => {
    const user = userEvent.setup();
    const archived = profile({ archivedAt: AT, status: "archived" });
    server.list
      .mockResolvedValueOnce(listOf(archived))
      .mockResolvedValueOnce(listOf({ ...archived, version: 2 }));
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
    expect(await screen.findByText(CHANGED_TEXT)).toBeTruthy();
    expect(server.restore).toHaveBeenCalledTimes(1);
  });

  it("K-6: recusa que não é conflito não relê a lista (salvar edição e arquivar)", async () => {
    const user = userEvent.setup();
    server.list.mockResolvedValue(listOf(profile()));
    server.update.mockRejectedValueOnce(FORBIDDEN);
    server.archive.mockRejectedValueOnce(FORBIDDEN);
    render(<PaymentProfilesPage />);
    const field = await openEdit(user);
    fireEvent.change(field, { target: { value: "Maquininha da loja" } });
    fireEvent.click(screen.getByRole("button", SAVE));
    await waitFor(() => expect(server.update).toHaveBeenCalledTimes(1));
    await screen.findByText(
      "Sua conta não tem acesso a esta loja ou a esta ação."
    );
    fireEvent.click(
      screen.getAllByRole("button", { name: "Cancelar" })[0] as HTMLElement
    );
    fireEvent.click(await screen.findByRole("button", { name: "Descartar" }));
    await waitFor(() => expect(screen.queryByLabelText(NAME_FIELD)).toBeNull());
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Maquininha" })
    );
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Arquivar forma de receber Maquininha",
      })
    );
    await waitFor(() => expect(server.archive).toHaveBeenCalledTimes(1));
    await screen.findByText(
      "Sua conta não tem acesso a esta loja ou a esta ação."
    );
    expect(server.list).toHaveBeenCalledTimes(1);
  });

  it("K-6: criar recusado por conflito não relê a lista", async () => {
    server.list.mockResolvedValue(listOf());
    server.create.mockRejectedValueOnce(CONFLICT);
    render(<PaymentProfilesPage />);
    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole("button", NEW_PROFILE));
    fireEvent.change(await screen.findByLabelText(NAME_FIELD), {
      target: { value: "Link de pagamento" },
    });
    fireEvent.click(screen.getByRole("button", CREATE));
    await waitFor(() => expect(server.create).toHaveBeenCalledTimes(1));
    await screen.findByText(
      "Esta forma de receber foi alterada em outro lugar. A lista foi atualizada."
    );
    expect(server.list).toHaveBeenCalledTimes(1);
  });
});
