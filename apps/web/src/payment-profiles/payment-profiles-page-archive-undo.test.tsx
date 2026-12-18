// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  archive: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
}));
const connection = vi.hoisted(() => ({ online: true }));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => connection.online,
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
      list: server.list,
      restore: server.restore,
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
const PROFILE_ID = "0199c2d0-0000-7000-8000-000000000001";
const ACTIVE: PaymentProfileReadModel = {
  archivedAt: null,
  createdAt: AT,
  id: PROFILE_ID,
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
const ARCHIVED: PaymentProfileReadModel = {
  ...ACTIVE,
  archivedAt: AT,
  status: "archived",
  version: 2,
};
const RESTORED: PaymentProfileReadModel = { ...ACTIVE, version: 3 };

const ARCHIVED_NOTICE = "Forma de receber “Maquininha” arquivada.";
const RESTORED_NOTICE = "Forma de receber “Maquininha” restaurada.";
const SHOW_ARCHIVED = "Incluir arquivados";
const UNDO = { name: "Desfazer" };

async function archiveMaquininha(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Maquininha" })
  );
  await user.click(
    await screen.findByRole("menuitem", {
      name: "Arquivar forma de receber Maquininha",
    })
  );
  await screen.findByText(ARCHIVED_NOTICE);
}

describe("Formas de receber, aviso de arquivada com Desfazer", {
  timeout: 20_000,
}, () => {
  beforeEach(() => {
    connection.online = true;
    server.archive.mockReset();
    server.list.mockReset();
    server.restore.mockReset();
    server.list.mockResolvedValue({ profiles: [ACTIVE] });
    server.archive.mockResolvedValue({ changed: true, profile: ARCHIVED });
    server.restore.mockResolvedValue({ changed: true, profile: RESTORED });
  });
  afterEach(cleanup);

  it("arquivar mostra o aviso com Desfazer, e Desfazer restaura a mesma forma e troca o aviso para restaurada", async () => {
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await archiveMaquininha(user);
    expect(server.archive).toHaveBeenCalledTimes(1);
    expect(server.archive.mock.calls[0]?.[0]).toMatchObject({
      expectedVersion: 1,
      id: PROFILE_ID,
    });

    server.list.mockResolvedValue({ profiles: [RESTORED] });
    await user.click(screen.getByRole("button", UNDO));

    await screen.findByText(RESTORED_NOTICE);
    expect(server.restore).toHaveBeenCalledTimes(1);
    expect(server.restore.mock.calls[0]?.[0]).toMatchObject({
      expectedVersion: 2,
      id: PROFILE_ID,
    });
    expect(server.archive).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(ARCHIVED_NOTICE)).toBeNull();
    expect(screen.queryByRole("button", UNDO)).toBeNull();
  });

  it("offline o Desfazer fica desligado, lê o motivo e não manda nada", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<PaymentProfilesPage />);
    await archiveMaquininha(user);

    connection.online = false;
    rerender(<PaymentProfilesPage />);

    const undo = await screen.findByRole("button", UNDO);
    expect(undo.getAttribute("aria-disabled")).toBe("true");
    expect(undo.hasAttribute("disabled")).toBe(false);
    expect(undo.getAttribute("aria-describedby")).toBe(
      "connection-required-text"
    );
    await user.click(undo);
    expect(server.restore).not.toHaveBeenCalled();
    expect(screen.getByText(ARCHIVED_NOTICE)).toBeTruthy();
  });

  it("uma restauração recusada mantém o aviso e o Desfazer para tentar de novo", async () => {
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await archiveMaquininha(user);
    server.restore.mockRejectedValueOnce({ code: "BAD_REQUEST", status: 400 });

    await user.click(screen.getByRole("button", UNDO));
    await waitFor(() => expect(server.restore).toHaveBeenCalledTimes(1));
    await screen.findByText(
      "Revise o método, as parcelas, o prazo e os valores das taxas."
    );
    expect(screen.getByText(ARCHIVED_NOTICE)).toBeTruthy();

    await user.click(screen.getByRole("button", UNDO));
    await screen.findByText(RESTORED_NOTICE);
    expect(server.restore).toHaveBeenCalledTimes(2);
  });

  it("uma restauração que bate numa versão mais nova tira o aviso e o Desfazer, que falhariam de novo", async () => {
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await archiveMaquininha(user);
    server.restore.mockRejectedValueOnce({ code: "CONFLICT", status: 409 });

    await user.click(screen.getByRole("button", UNDO));
    await screen.findByText(
      "Esta forma de receber foi alterada em outro lugar. A lista foi atualizada."
    );
    expect(screen.queryByRole("button", UNDO)).toBeNull();
    expect(screen.queryByText(ARCHIVED_NOTICE)).toBeNull();
  });

  it("o aviso de restaurada de um Restaurar da linha não traz Desfazer", async () => {
    const user = userEvent.setup();
    server.list.mockResolvedValue({ profiles: [ARCHIVED] });
    render(<PaymentProfilesPage />);
    await user.click(
      await screen.findByRole("checkbox", { name: SHOW_ARCHIVED })
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Restaurar forma de receber Maquininha",
      })
    );
    await screen.findByText(RESTORED_NOTICE);
    expect(screen.queryByRole("button", UNDO)).toBeNull();
  });
});
