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
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";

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
const NAME_FIELD = "Nome da forma de receber";
const SAVE = { name: "Salvar alterações" };
const TYPED = "Maquininha da loja";
const GENERIC = "Não foi possível concluir. Revise os dados e tente novamente.";
const SAVED = /atualizada\./;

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

describe("Formas de receber, editar com 5xx", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
  });
  afterEach(cleanup);

  it.each([500, 502])(
    "editar com %i avisa a dúvida, mantém o nome digitado, relê a lista e não diz que salvou",
    async (status) => {
      const user = userEvent.setup();
      server.list.mockResolvedValue({ profiles: [existing] });
      server.update.mockRejectedValueOnce({ status });
      render(<PaymentProfilesPage />);
      await user.click(
        await screen.findByRole("button", {
          name: "Mais ações para Maquininha",
        })
      );
      await user.click(
        await screen.findByRole("menuitem", {
          name: "Editar forma de receber Maquininha",
        })
      );
      fireEvent.change(await screen.findByLabelText(NAME_FIELD), {
        target: { value: TYPED },
      });
      fireEvent.click(screen.getByRole("button", SAVE));

      await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
      expect(
        (await screen.findAllByText(CHANGE_FAULT_UNKNOWN)).length
      ).toBeGreaterThan(0);
      expect(server.update).toHaveBeenCalledTimes(1);
      expect(server.update).toHaveBeenCalledWith(
        expect.objectContaining({ id: existing.id, name: TYPED })
      );
      expect(
        (screen.getByLabelText(NAME_FIELD) as HTMLInputElement).value
      ).toBe(TYPED);
      expect(screen.queryByText(SAVED)).toBeNull();
      expect(screen.queryByText(GENERIC)).toBeNull();
    }
  );
});
