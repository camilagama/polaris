// @vitest-environment happy-dom
import type { PaymentProfileReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  archive: vi.fn(),
  create: vi.fn(),
  list: vi.fn(),
  /** The function the screen hands to `useConnectionReturn`: the test calls it when the connection "comes back". */
  onReturn: null as null | (() => void),
  restore: vi.fn(),
  update: vi.fn(),
  workerAnswers: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: (onReturn: () => void) => {
    server.onReturn = onReturn;
    return true;
  },
  workerAnswers: server.workerAnswers,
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
const NOT_CONFIRMED = /Não deu para confirmar se a forma de receber/;
const NEW_PROFILE = { name: "Nova forma de receber" };
const CREATE = { name: "Criar forma de receber" };
const NOT_LOADED_TEXT =
  "As formas de receber não carregaram. Elas aparecem quando a conexão voltar.";

const MAQUININHA: PaymentProfileReadModel = {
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

/** What `fetch` throws when the answer never came. */
const noAnswer = () => new TypeError("Failed to fetch");

function connectionComesBack() {
  act(() => {
    server.onReturn?.();
  });
}

describe("Formas de receber lê a lista de novo quando a conexão volta", () => {
  beforeEach(() => {
    for (const mock of [
      server.archive,
      server.create,
      server.list,
      server.restore,
      server.update,
      server.workerAnswers,
    ]) {
      mock.mockReset();
    }
    server.onReturn = null;
    // the Worker does not answer: nothing is read until the connection returns
    server.workerAnswers.mockResolvedValue(false);
  });
  afterEach(cleanup);

  it("a lista que não carregou aparece quando a conexão volta, e o aviso some", async () => {
    server.list
      .mockRejectedValueOnce(noAnswer())
      .mockResolvedValue({ profiles: [MAQUININHA] });
    render(<PaymentProfilesPage />);
    await screen.findByText(NOT_LOADED_TEXT);
    expect(server.list).toHaveBeenCalledTimes(1);

    connectionComesBack();

    await screen.findByText("Maquininha");
    expect(server.list).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(NOT_LOADED_TEXT)).toBeNull();
  });

  it("depois de criar com resposta cortada, a conexão que volta confere a lista", async () => {
    server.list.mockResolvedValue({ profiles: [] });
    server.create.mockRejectedValueOnce(noAnswer());
    render(<PaymentProfilesPage />);
    fireEvent.click(await screen.findByRole("button", NEW_PROFILE));
    fireEvent.change(await screen.findByLabelText(NAME_FIELD), {
      target: { value: "Maquininha" },
    });
    fireEvent.click(screen.getByRole("button", CREATE));
    await screen.findByText(NOT_CONFIRMED);
    expect(server.list).toHaveBeenCalledTimes(1);
    server.list.mockResolvedValue({ profiles: [MAQUININHA] });

    connectionComesBack();

    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    await screen.findByText("Maquininha");
  });

  it("com a lista lida e nada em dúvida, a conexão que volta não lê de novo", async () => {
    server.list.mockResolvedValue({ profiles: [MAQUININHA] });
    render(<PaymentProfilesPage />);
    await screen.findByText("Maquininha");

    connectionComesBack();

    await act(async () => {
      await new Promise<void>((done) => setImmediate(done));
    });
    expect(server.list).toHaveBeenCalledTimes(1);
  });
});
