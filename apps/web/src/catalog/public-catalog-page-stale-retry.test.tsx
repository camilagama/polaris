// @vitest-environment happy-dom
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
  setup: vi.fn(),
  unpublishProducts: vi.fn(),
}));

const connection = vi.hoisted(() => ({
  onReturn: (() => undefined) as () => void,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: (onReturn: () => void) => {
    connection.onReturn = onReturn;
    return true;
  },
  workerAnswers: () => Promise.resolve(false),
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
    publicCatalog: {
      setup: server.setup,
      unpublishProducts: server.unpublishProducts,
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

const { PublicCatalogPage } = await import("./public-catalog-page");

const NO_ANSWER = new TypeError("Failed to fetch");
const CUT_NOTICE = /Não sabemos se a alteração foi salva/;
const LOAD_NOTICE = /Não foi possível carregar/;
const MUG = "7f3a9c1e-2b4d-4e6f-8a1b-3c5d7e9f0a12";

function setupWith(publicName: string) {
  return {
    enabled: true,
    profile: {
      description: null,
      instagram: null,
      publicName,
      published: false,
      slug: "loja",
      version: 2,
      whatsapp: null,
    },
    publicOrigin: "https://catalogo.example",
    publishedProductIds: [MUG],
  };
}

const nameField = () =>
  screen.getByLabelText("Nome público") as HTMLInputElement;

async function connectionReturns() {
  await act(() => Promise.resolve(connection.onReturn()));
}

describe("o catálogo público quando a conexão volta", () => {
  beforeEach(() => {
    connection.onReturn = () => undefined;
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    server.list.mockResolvedValue({ products: [{ id: MUG, name: "Caneca" }] });
  });
  afterEach(cleanup);

  it("lê de novo a página que ficou sem resposta", async () => {
    server.setup
      .mockRejectedValueOnce(NO_ANSWER)
      .mockResolvedValueOnce(setupWith("Loja do Zé"));
    render(<PublicCatalogPage />);
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.queryByLabelText("Nome público")).toBeNull();

    await connectionReturns();

    await waitFor(() => expect(nameField().value).toBe("Loja do Zé"));
    expect(server.setup).toHaveBeenCalledTimes(2);
  });

  it("depois de um comando cortado, lê de novo e deixa o que foi digitado", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith("Loja do Zé"))
      .mockResolvedValueOnce(setupWith("Loja do Zé no servidor"));
    server.unpublishProducts.mockRejectedValue(NO_ANSWER);
    render(<PublicCatalogPage />);
    await waitFor(() => expect(nameField().value).toBe("Loja do Zé"));

    fireEvent.change(nameField(), { target: { value: "Zé Importados" } });
    fireEvent.click(
      screen.getByRole("switch", { name: "Mostrar Caneca no catálogo" })
    );
    await waitFor(() => expect(server.unpublishProducts).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(CUT_NOTICE)).not.toBeNull());
    expect(server.setup).toHaveBeenCalledTimes(1);

    await connectionReturns();

    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        screen
          .getByRole("switch", { name: "Mostrar Caneca no catálogo" })
          .getAttribute("aria-disabled")
      ).not.toBe("true")
    );
    expect(nameField().value).toBe("Zé Importados");
  });

  it("sem leitura velha, a volta da conexão não lê de novo", async () => {
    server.setup.mockResolvedValue(setupWith("Loja do Zé"));
    render(<PublicCatalogPage />);
    await waitFor(() => expect(nameField().value).toBe("Loja do Zé"));

    await connectionReturns();

    expect(server.setup).toHaveBeenCalledTimes(1);
    expect(server.list).toHaveBeenCalledTimes(1);
  });
});

describe("o botão de tentar de novo do catálogo público", () => {
  beforeEach(() => {
    connection.onReturn = () => undefined;
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    server.list.mockResolvedValue({ products: [{ id: MUG, name: "Caneca" }] });
  });
  afterEach(cleanup);

  it("relê a página e some com o aviso de erro", async () => {
    server.setup
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(setupWith("Loja do Zé"));
    render(<PublicCatalogPage />);
    const retry = await screen.findByRole("button", {
      name: "Tentar novamente",
    });
    expect(server.setup).toHaveBeenCalledTimes(1);
    expect(screen.getByText(LOAD_NOTICE)).toBeTruthy();

    fireEvent.click(retry);

    await waitFor(() => expect(nameField().value).toBe("Loja do Zé"));
    expect(server.setup).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
    expect(screen.queryByText(LOAD_NOTICE)).toBeNull();
  });

  it("tira o aviso na hora, antes de a nova leitura responder", async () => {
    server.setup
      .mockRejectedValueOnce(new Error("boom"))
      .mockReturnValueOnce(new Promise(() => undefined));
    render(<PublicCatalogPage />);
    const retry = await screen.findByRole("button", {
      name: "Tentar novamente",
    });
    expect(screen.getByText(LOAD_NOTICE)).toBeTruthy();

    fireEvent.click(retry);

    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
    expect(screen.queryByText(LOAD_NOTICE)).toBeNull();
  });
});
