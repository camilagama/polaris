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
const ALREADY_EXISTS = /Já existe uma forma de receber/;
const CUT = { code: "SERVICE_UNAVAILABLE" };
const NAME_FIELD = "Nome da forma de receber";
const SAVE = { name: "Salvar alterações" };

const existing: PaymentProfileReadModel = {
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
};
const other: PaymentProfileReadModel = {
  ...existing,
  id: "0199c2d0-0000-7000-8000-000000000003",
  name: "Link de pagamento",
};

describe("Formas de receber ao editar depois de resposta cortada", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
  });
  afterEach(cleanup);

  it("reenviar a edição com o nome de outra forma da lista não pergunta Já existe e salva normalmente", async () => {
    const user = userEvent.setup();
    server.list.mockResolvedValue({ profiles: [existing, other] });
    server.update.mockRejectedValueOnce(CUT).mockResolvedValueOnce({});
    render(<PaymentProfilesPage />);
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Maquininha" })
    );
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Editar forma de receber Maquininha",
      })
    );
    fireEvent.change(await screen.findByLabelText(NAME_FIELD), {
      target: { value: "Maquininha da loja" },
    });
    fireEvent.click(screen.getByRole("button", SAVE));
    await screen.findByRole("button", { name: "Fechar e conferir" });
    await waitFor(() => expect(server.update).toHaveBeenCalledTimes(1));

    fireEvent.change(screen.getByLabelText(NAME_FIELD), {
      target: { value: "link de pagamento" },
    });
    fireEvent.click(screen.getByRole("button", SAVE));

    await waitFor(() => expect(server.update).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(ALREADY_EXISTS)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Criar mesmo assim" })
    ).toBeNull();
    expect(server.update.mock.calls[1]?.[0]).toMatchObject({
      id: existing.id,
      name: "link de pagamento",
    });
    expect(server.create).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByLabelText(NAME_FIELD)).toBeNull());
  });
});
