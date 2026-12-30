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
import { hasUnsentWork } from "../lib/unsent-work";

const server = vi.hoisted(() => ({
  list: vi.fn(),
  saveProfile: vi.fn(),
  setPublished: vi.fn(),
  setup: vi.fn(),
}));

const connection = vi.hoisted(() => ({
  answers: true,
  onReturn: (() => undefined) as () => void,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: (onReturn: () => void) => {
    connection.onReturn = onReturn;
    return true;
  },
  workerAnswers: () => Promise.resolve(connection.answers),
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
      saveProfile: server.saveProfile,
      setPublished: server.setPublished,
      setup: server.setup,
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

function setupWith(published: boolean) {
  return {
    enabled: true,
    profile: {
      description: null,
      instagram: null,
      publicName: "Loja",
      published,
      slug: "loja",
      version: 2,
      whatsapp: null,
    },
    publicOrigin: "https://catalogo.example",
    publishedProductIds: [],
  };
}

const NO_PROFILE = { ...setupWith(false), profile: null };

const field = (label: string) =>
  screen.getByLabelText(label) as HTMLInputElement;

function type(label: string, value: string) {
  fireEvent.change(field(label), { target: { value } });
}

const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

async function renderPage() {
  render(<PublicCatalogPage />);
  await screen.findByLabelText("Nome público");
}

async function connectionReturns() {
  await act(() => Promise.resolve(connection.onReturn()));
}

beforeEach(() => {
  connection.answers = true;
  connection.onReturn = () => undefined;
  for (const mock of Object.values(server)) {
    mock.mockReset();
  }
  server.list.mockResolvedValue({ products: [] });
  server.saveProfile.mockResolvedValue({});
  server.setPublished.mockResolvedValue({});
});
afterEach(cleanup);

describe("o catálogo público: a leitura da página", () => {
  it("um corte só na leitura, com o servidor respondendo, mostra o erro e Tentar novamente", async () => {
    server.setup.mockRejectedValue(NO_ANSWER);
    render(<PublicCatalogPage />);

    expect(
      await screen.findByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
    expect(document.body.textContent).toContain(
      "Não foi possível carregar o catálogo público: a conexão falhou."
    );
  });

  it("depois de carregar na volta da conexão, outra volta não lê de novo", async () => {
    connection.answers = false;
    server.setup
      .mockRejectedValueOnce(NO_ANSWER)
      .mockResolvedValue(setupWith(false));
    render(<PublicCatalogPage />);
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    await connectionReturns();
    await screen.findByLabelText("Nome público");

    await connectionReturns();

    expect(server.setup).toHaveBeenCalledTimes(2);
  });

  it("sem perfil ainda, o endereço acompanha o nome digitado", async () => {
    server.setup.mockResolvedValue(NO_PROFILE);
    await renderPage();

    type("Nome público", "Loja da Ana");

    expect(field("Endereço").value).toBe("loja-da-ana");
  });
});

describe("o catálogo público: o que fica na tela entre um comando e outro", () => {
  it("salvar de novo tira o erro antigo de baixo do campo", async () => {
    server.setup.mockResolvedValue(NO_PROFILE);
    server.saveProfile.mockRejectedValueOnce(
      Object.assign(new Error("x"), {
        code: "CONFLICT",
        data: { reason: "public_catalog_slug_taken" },
        status: 409,
      })
    );
    await renderPage();
    type("Nome público", "Loja da Ana");
    press("Criar perfil");
    await waitFor(() =>
      expect(field("Endereço").getAttribute("aria-invalid")).toBe("true")
    );

    press("Criar perfil");

    await screen.findByText("Perfil salvo.");
    expect(field("Endereço").getAttribute("aria-invalid")).not.toBe("true");
  });

  it("um comando novo tira a mensagem do anterior enquanto é enviado", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith(false))
      .mockResolvedValue(setupWith(true));
    await renderPage();
    press("Ligar catálogo");
    await screen.findByText("Catálogo ligado.");
    const off = await screen.findByRole<HTMLButtonElement>("button", {
      name: "Desligar catálogo",
    });
    await waitFor(() => expect(off.disabled).toBe(false));
    server.setPublished.mockReturnValue(new Promise(() => undefined));

    fireEvent.click(off);

    expect(screen.queryByText("Catálogo ligado.")).toBeNull();
  });

  it("digitar no perfil não apaga o que o interruptor respondeu", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith(false))
      .mockResolvedValue(setupWith(true));
    await renderPage();
    press("Ligar catálogo");
    await screen.findByText("Catálogo ligado.");
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));

    type("Nome público", "Outra loja");

    expect(screen.getByText("Catálogo ligado.")).toBeTruthy();
  });
});

describe("o catálogo público: texto digitado e não salvo", () => {
  it("conta como trabalho não enviado até voltar ao que está salvo", async () => {
    server.setup.mockResolvedValue(setupWith(false));
    await renderPage();
    expect(hasUnsentWork()).toBe(false);

    type("Nome público", "Outra loja");
    expect(hasUnsentWork()).toBe(true);

    type("Nome público", "Loja");
    expect(hasUnsentWork()).toBe(false);
  });
});
