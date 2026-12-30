// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publicCatalogErrorMessage } from "./public-catalog-errors";

const server = vi.hoisted(() => ({
  list: vi.fn(),
  setup: vi.fn(),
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
    product: { list: server.list },
    publicCatalog: { setup: server.setup },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { PublicCatalogPage } = await import("./public-catalog-page");

const CONNECTION_FAILED =
  "Não foi possível carregar o catálogo público: a conexão falhou. Tente novamente.";
const LOAD_FAILED =
  "Não foi possível carregar o catálogo público. Tente novamente.";

const ANY_LOAD_ERROR = /Não foi possível carregar/;

/** What `fetch` throws when the request never got an answer. */
const noAnswer = () => new TypeError("Failed to fetch");

beforeEach(() => {
  for (const mock of Object.values(server)) {
    mock.mockReset();
  }
  server.list.mockResolvedValue({ products: [] });
});
afterEach(cleanup);

describe("Catálogo público: a leitura no servidor", () => {
  it("sem resposta e com o Worker respondendo ao teste, diz que a conexão falhou", async () => {
    server.setup.mockRejectedValue(noAnswer());
    server.workerAnswers.mockResolvedValue(true);
    render(<PublicCatalogPage />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "Não foi possível carregar o catálogo público: a conexão falhou."
    );
  });

  it("sem o Worker responder, o aviso de conexão continua mandando", async () => {
    server.setup.mockRejectedValue(noAnswer());
    server.workerAnswers.mockResolvedValue(false);
    render(<PublicCatalogPage />);

    await waitFor(() => expect(server.workerAnswers).toHaveBeenCalled());
    // the skeleton leaves once the page has decided what the failed read was
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.queryByText(ANY_LOAD_ERROR)).toBeNull();
  });

  it("a frase inteira é a do corte", () => {
    expect(publicCatalogErrorMessage(noAnswer(), "load")).toBe(
      CONNECTION_FAILED
    );
  });

  it("com um erro 500, mantém o texto de antes", () => {
    expect(
      publicCatalogErrorMessage(
        { code: "INTERNAL_SERVER_ERROR", status: 500 },
        "load"
      )
    ).toBe(LOAD_FAILED);
  });
});
