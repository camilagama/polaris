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
  list: vi.fn(),
  /** The function the screen hands to `useConnectionReturn`: the test calls it when the connection "comes back". */
  onReturn: null as null | (() => void),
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
      archive: vi.fn(),
      create: vi.fn(),
      list: server.list,
      restore: vi.fn(),
      update: vi.fn(),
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
const NOT_LOADED_TEXT =
  "As formas de receber não carregaram. Elas aparecem quando a conexão voltar.";
const LOAD_ERROR = /Não foi possível carregar as formas de receber/;
const RETRY = { name: "Tentar novamente" };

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

async function connectionComesBack() {
  await act(async () => {
    server.onReturn?.();
    await new Promise<void>((done) => setImmediate(done));
  });
}

describe("Formas de receber, a releitura de quando a conexão volta falha", () => {
  beforeEach(() => {
    server.list.mockReset();
    server.workerAnswers.mockReset();
    server.workerAnswers.mockResolvedValue(false);
    server.onReturn = null;
  });
  afterEach(cleanup);

  it("no servidor, troca a frase da conexão pelo erro, e Tentar novamente mostra a lista", async () => {
    server.list
      .mockRejectedValueOnce(noAnswer())
      .mockRejectedValueOnce({ code: "INTERNAL_SERVER_ERROR" })
      .mockResolvedValue({ profiles: [MAQUININHA] });
    render(<PaymentProfilesPage />);
    await screen.findByText(NOT_LOADED_TEXT);

    await connectionComesBack();

    expect(screen.queryByText(NOT_LOADED_TEXT)).toBeNull();
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
    expect(server.list).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", RETRY));

    await screen.findByText("Maquininha");
    expect(server.list).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });

  it("de novo sem conexão, mantém a frase da conexão e não mostra erro", async () => {
    server.list.mockRejectedValue(noAnswer());
    render(<PaymentProfilesPage />);
    await screen.findByText(NOT_LOADED_TEXT);

    await connectionComesBack();

    await waitFor(() => expect(server.list).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(NOT_LOADED_TEXT)).toBeTruthy();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
    expect(screen.queryByRole("button", RETRY)).toBeNull();
  });
});
