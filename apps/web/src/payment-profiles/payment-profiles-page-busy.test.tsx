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

const { PaymentProfilesPage } = await import("./payment-profiles-page");

const AT = "2026-10-30T12:00:00.000Z";
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;
const ARCHIVE = { name: "Arquivar forma de receber Maquininha" };
const RESTORE = { name: "Restaurar forma de receber Maquininha" };
const MENU = { name: "Mais ações para Maquininha" };
const OTHER_MENU = { name: "Mais ações para Link de pagamento" };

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
const ARCHIVED: PaymentProfileReadModel = {
  ...ACTIVE,
  archivedAt: AT,
  status: "archived",
  version: 2,
};
const OTHER: PaymentProfileReadModel = {
  ...ACTIVE,
  id: "0199c2d0-0000-7000-8000-000000000003",
  name: "Link de pagamento",
};

const never = () => new Promise(() => undefined);

beforeEach(() => {
  for (const mock of Object.values(server)) {
    mock.mockReset();
  }
  server.list.mockResolvedValue({ profiles: [ACTIVE, OTHER] });
});
afterEach(cleanup);

describe("Formas de receber com um comando em curso", {
  timeout: 20_000,
}, () => {
  it("salvando: o botão diz Salvando…, fica desligado e não cria outra vez", async () => {
    server.create.mockImplementation(never);
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await user.click(
      await screen.findByRole("button", { name: "Nova forma de receber" })
    );
    fireEvent.change(await screen.findByLabelText("Nome da forma de receber"), {
      target: { value: "Boleto" },
    });

    await user.click(
      screen.getByRole("button", { name: "Criar forma de receber" })
    );

    const saving = (await screen.findByRole("button", {
      name: "Salvando…",
    })) as HTMLButtonElement;
    expect(saving.disabled).toBe(true);
    await user.click(saving);
    expect(server.create).toHaveBeenCalledTimes(1);
  });

  it("arquivando uma forma, o menu das outras não abre", async () => {
    server.archive.mockImplementation(never);
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await user.click(await screen.findByRole("button", MENU));
    await user.click(await screen.findByRole("menuitem", ARCHIVE));

    const other = screen.getByRole("button", OTHER_MENU) as HTMLButtonElement;
    await waitFor(() => expect(other.disabled).toBe(true));
    await user.click(other);
    expect(screen.queryByRole("menuitem")).toBeNull();
    expect(server.archive).toHaveBeenCalledTimes(1);
  });

  it("restaurando, Restaurar fica desligado e o segundo toque não envia", async () => {
    server.list.mockResolvedValue({ profiles: [ARCHIVED] });
    server.restore.mockImplementation(never);
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await user.click(
      await screen.findByRole("checkbox", { name: "Incluir arquivados" })
    );
    const restore = (await screen.findByRole(
      "button",
      RESTORE
    )) as HTMLButtonElement;

    await user.click(restore);

    expect(restore.disabled).toBe(true);
    await user.click(restore);
    expect(server.restore).toHaveBeenCalledTimes(1);
  });

  it("desfazendo o arquivamento, Desfazer aparece desligado", async () => {
    server.list.mockResolvedValue({ profiles: [ACTIVE] });
    server.archive.mockResolvedValue({ changed: true, profile: ARCHIVED });
    server.restore.mockImplementation(never);
    const user = userEvent.setup();
    render(<PaymentProfilesPage />);
    await user.click(await screen.findByRole("button", MENU));
    await user.click(await screen.findByRole("menuitem", ARCHIVE));
    const undo = await screen.findByRole("button", { name: "Desfazer" });
    await waitFor(() => expect(undo.getAttribute("aria-disabled")).toBeNull());

    await user.click(undo);

    await waitFor(() =>
      expect(undo.getAttribute("aria-disabled")).toBe("true")
    );
  });
});
