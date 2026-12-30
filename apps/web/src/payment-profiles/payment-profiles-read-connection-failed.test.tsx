// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { errorText } from "./payment-profiles-page";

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
  orpcClient: { paymentProfile: { list: server.list } },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { PaymentProfilesPage } = await import("./payment-profiles-page");

const SUBJECT = "as formas de receber";
const CONNECTION_FAILED =
  "Não foi possível carregar as formas de receber: a conexão falhou. Tente novamente.";
const LOAD_FAILED =
  "Não foi possível carregar as formas de receber. Tente novamente.";

const ANY_LOAD_ERROR = /Não foi possível carregar/;

/** What `fetch` throws when the request never got an answer. */
const noAnswer = () => new TypeError("Failed to fetch");

beforeEach(() => {
  server.list.mockReset();
  server.workerAnswers.mockReset();
});
afterEach(cleanup);

describe("Formas de receber: a leitura no servidor", () => {
  it("sem resposta e com o Worker respondendo ao teste, diz que a conexão falhou", async () => {
    server.list.mockRejectedValue(noAnswer());
    server.workerAnswers.mockResolvedValue(true);
    render(<PaymentProfilesPage />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "Não foi possível carregar as formas de receber: a conexão falhou."
    );
  });

  it("sem o Worker responder, o aviso de conexão continua mandando", async () => {
    server.list.mockRejectedValue(noAnswer());
    server.workerAnswers.mockResolvedValue(false);
    render(<PaymentProfilesPage />);

    expect(
      await screen.findByText(
        "As formas de receber não carregaram. Elas aparecem quando a conexão voltar."
      )
    ).toBeTruthy();
    expect(screen.queryByText(ANY_LOAD_ERROR)).toBeNull();
  });

  it("a frase inteira é a do corte", () => {
    expect(errorText(noAnswer(), SUBJECT, LOAD_FAILED)).toBe(CONNECTION_FAILED);
  });

  it("com um erro 500, mantém o texto de antes", () => {
    expect(
      errorText(
        { code: "INTERNAL_SERVER_ERROR", status: 500 },
        SUBJECT,
        LOAD_FAILED
      )
    ).toBe(LOAD_FAILED);
  });
});
