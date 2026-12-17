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
import {
  CHANGE_CUT_BY_SERVER,
  CHANGE_FAULT_UNKNOWN,
  isPlatformCut,
} from "../lib/rpc-error";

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

const { lifecycleNotConfirmedText, PaymentProfilesPage, saveNotConfirmedText } =
  await import("./payment-profiles-page");

const AT = "2026-10-30T12:00:00.000Z";
const NO_FEE = { fixedAmount: null, mode: "none", percentage: null } as const;
const NAME_FIELD = "Nome da forma de receber";
const NEW_PROFILE = { name: "Nova forma de receber" };
const CREATE = { name: "Criar forma de receber" };
const CREATE_ANYWAY = { name: "Criar mesmo assim" };
const DUPLICATE_WARNING =
  "Já existe uma forma de receber chamada “Link de pagamento” na lista.";
const GENERIC = "Não foi possível concluir. Revise os dados e tente novamente.";
const ARCHIVED_DONE = /arquivada\./;
const RESTORED_DONE = /restaurada\./;
const FAULT_STATUSES = [500, 502, 503, 504];

const fault = (status: number) => ({ status });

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
const LINK = profile({
  id: "0199c2d0-0000-7000-8000-000000000003",
  name: "Link de pagamento",
});

async function typeNewName(name: string) {
  fireEvent.click(await screen.findByRole("button", NEW_PROFILE));
  fireEvent.change(await screen.findByLabelText(NAME_FIELD), {
    target: { value: name },
  });
}

describe("o texto da dúvida de uma escrita com qualquer 5xx", () => {
  it("salvar, arquivar e restaurar com 500, 502, 503 e 504 dizem que pode ter sido salvo", () => {
    for (const status of FAULT_STATUSES) {
      expect(saveNotConfirmedText(fault(status))).toBe(CHANGE_FAULT_UNKNOWN);
      expect(lifecycleNotConfirmedText(fault(status))).toBe(
        CHANGE_FAULT_UNKNOWN
      );
    }
  });

  it("o corte da plataforma continua com a frase dele, antes da do 5xx", () => {
    const cut = {
      code: "SERVICE_UNAVAILABLE",
      data: { reason: "platform_cut" },
      status: 503,
    };
    expect(isPlatformCut(cut)).toBe(true);
    expect(lifecycleNotConfirmedText(cut)).toBe(CHANGE_CUT_BY_SERVER);
    expect(saveNotConfirmedText(cut)).toContain("O Polaris está ocupado.");
    expect(saveNotConfirmedText(cut)).not.toBe(CHANGE_FAULT_UNKNOWN);
  });

  it("recusa 4xx e erro só com código, sem status, seguem sem dúvida", () => {
    for (const error of [
      fault(400),
      fault(409),
      { code: "INTERNAL_SERVER_ERROR" },
    ]) {
      expect(saveNotConfirmedText(error)).toBeNull();
      expect(lifecycleNotConfirmedText(error)).toBeNull();
    }
  });
});

describe("Formas de receber, escrita com 500", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
  });
  afterEach(cleanup);

  it("criar com 500 avisa a dúvida, mantém o formulário e relê a lista; criar de novo pergunta antes", async () => {
    server.list.mockResolvedValueOnce(listOf()).mockResolvedValue(listOf(LINK));
    server.create.mockRejectedValueOnce(fault(500)).mockResolvedValueOnce({});
    render(<PaymentProfilesPage />);
    await typeNewName("Link de pagamento");
    fireEvent.click(screen.getByRole("button", CREATE));
    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));

    expect(
      (await screen.findAllByText(CHANGE_FAULT_UNKNOWN)).length
    ).toBeGreaterThan(0);
    expect(screen.queryByText(GENERIC)).toBeNull();
    expect((screen.getByLabelText(NAME_FIELD) as HTMLInputElement).value).toBe(
      "Link de pagamento"
    );

    fireEvent.click(screen.getByRole("button", CREATE));

    expect(await screen.findByText(DUPLICATE_WARNING)).toBeTruthy();
    expect(server.create).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", CREATE_ANYWAY));
    await waitFor(() => expect(server.create).toHaveBeenCalledTimes(2));
  });

  it("arquivar com 500 avisa a dúvida, relê a lista e não diz que arquivou", async () => {
    const user = userEvent.setup();
    server.list.mockResolvedValue(listOf(profile()));
    server.archive.mockRejectedValueOnce(fault(500));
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
    expect(await screen.findByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    expect(screen.queryByText(ARCHIVED_DONE)).toBeNull();
    expect(screen.queryByText(GENERIC)).toBeNull();
  });

  it("restaurar com 500 avisa a dúvida, relê a lista e não diz que restaurou", async () => {
    const user = userEvent.setup();
    server.list.mockResolvedValue(
      listOf(profile({ archivedAt: AT, status: "archived" }))
    );
    server.restore.mockRejectedValueOnce(fault(500));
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
    expect(await screen.findByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    expect(screen.queryByText(RESTORED_DONE)).toBeNull();
    expect(screen.queryByText(GENERIC)).toBeNull();
  });
});
