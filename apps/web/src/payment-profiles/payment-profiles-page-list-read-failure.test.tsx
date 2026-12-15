// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  list: vi.fn(),
  workerAnswers: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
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

const NOT_LOADED_TEXT =
  "As formas de receber não carregaram. Elas aparecem quando a conexão voltar.";
const LOAD_ERROR = /Não foi possível carregar as formas de receber/;

/** What `fetch` throws when the request never got an answer. */
const noAnswer = () => new TypeError("Failed to fetch");

describe("Formas de receber, a lista que não foi lida", () => {
  beforeEach(() => {
    server.list.mockReset();
    server.workerAnswers.mockReset();
  });
  afterEach(cleanup);

  it("sem conexão e sem o Worker responder, diz que a lista não carregou e volta com a conexão", async () => {
    server.list.mockRejectedValue(noAnswer());
    server.workerAnswers.mockResolvedValue(false);
    render(<PaymentProfilesPage />);

    expect(await screen.findByText(NOT_LOADED_TEXT)).toBeTruthy();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });

  it("falha de conexão com o Worker respondendo é erro de leitura, com a opção de tentar de novo", async () => {
    server.list.mockRejectedValue(noAnswer());
    server.workerAnswers.mockResolvedValue(true);
    render(<PaymentProfilesPage />);

    expect(await screen.findByText(LOAD_ERROR)).toBeTruthy();
    expect(screen.queryByText(NOT_LOADED_TEXT)).toBeNull();
  });

  it("erro do servidor, mesmo com o Worker sem responder, é erro de leitura e não conexão", async () => {
    server.list.mockRejectedValue({ code: "INTERNAL_SERVER_ERROR" });
    server.workerAnswers.mockResolvedValue(false);
    render(<PaymentProfilesPage />);

    expect(await screen.findByText(LOAD_ERROR)).toBeTruthy();
    expect(screen.queryByText(NOT_LOADED_TEXT)).toBeNull();
  });
});
