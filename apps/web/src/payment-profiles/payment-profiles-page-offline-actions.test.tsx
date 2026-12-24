// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  archive: vi.fn(),
  create: vi.fn(),
  list: vi.fn(),
  restore: vi.fn(),
}));
const connection = vi.hoisted(() => ({ online: false }));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => connection.online,
  workerAnswers: () => Promise.resolve(false),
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

const { PaymentProfilesPage } = await import("./payment-profiles-page");

const AT = "2026-10-30T12:00:00.000Z";
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;
const NOT_LOADED =
  "As formas de receber não carregaram. Elas aparecem quando a conexão voltar.";
const EMPTY = "Nenhuma forma de receber cadastrada.";
const REASON_ID = "connection-required-text";
const ARCHIVE = { name: "Arquivar forma de receber Maquininha" };
const RESTORE = { name: "Restaurar forma de receber Maquininha" };

const ACTIVE: PaymentProfileReadModel = {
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

beforeEach(() => {
  connection.online = false;
  for (const mock of Object.values(server)) {
    mock.mockReset();
  }
  server.list.mockResolvedValue({ profiles: [ACTIVE] });
});
afterEach(cleanup);

describe("Formas de receber sem conexão", { timeout: 20_000 }, () => {
  it("antes da primeira leitura diz que a lista não carregou, e não que não há nenhuma", () => {
    server.list.mockReturnValue(new Promise(() => undefined));
    render(<PaymentProfilesPage />);
    expect(screen.getByText(NOT_LOADED)).toBeTruthy();
    expect(screen.queryByText(EMPTY)).toBeNull();
  });

  it("Criar não envia nada e o digitado fica", async () => {
    render(<PaymentProfilesPage />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Nova forma de receber" })
    );
    const name = await screen.findByLabelText("Nome da forma de receber");
    fireEvent.change(name, { target: { value: "Link de pagamento" } });

    fireEvent.click(
      screen.getByRole("button", { name: "Criar forma de receber" })
    );

    expect(server.create).not.toHaveBeenCalled();
    expect((name as HTMLInputElement).value).toBe("Link de pagamento");
  });

  it("Arquivar não envia nada e o menu fica aberto, ao lado do motivo", async () => {
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Maquininha" })
    );

    const item = await screen.findByRole("menuitem", ARCHIVE);
    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(item.getAttribute("aria-describedby")).toBe(REASON_ID);
    await user.click(item);

    expect(server.archive).not.toHaveBeenCalled();
    expect(screen.queryByRole("menuitem", ARCHIVE)).not.toBeNull();
  });

  it("Restaurar fica desligado com o motivo da conexão e não envia nada", async () => {
    server.list.mockResolvedValue({
      profiles: [{ ...ACTIVE, archivedAt: AT, status: "archived" }],
    });
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await user.click(
      await screen.findByRole("checkbox", { name: "Incluir arquivados" })
    );
    const restore = await screen.findByRole("button", RESTORE);

    expect(restore.getAttribute("aria-disabled")).toBe("true");
    expect(restore.getAttribute("aria-describedby")).toBe(REASON_ID);
    await user.click(restore);
    expect(server.restore).not.toHaveBeenCalled();
  });
});
