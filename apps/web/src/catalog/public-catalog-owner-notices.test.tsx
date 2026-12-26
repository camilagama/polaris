// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  list: vi.fn(),
  publishProducts: vi.fn(),
  saveProfile: vi.fn(),
  setPublished: vi.fn(),
  setup: vi.fn(),
  unpublishProducts: vi.fn(),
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
    publicCatalog: {
      publishProducts: server.publishProducts,
      saveProfile: server.saveProfile,
      setPublished: server.setPublished,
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

const MUG = "7f3a9c1e-2b4d-4e6f-8a1b-3c5d7e9f0a12";
const ARCHIVED = "1d2c3b4a-5e6f-4a7b-9c8d-0e1f2a3b4c5d";

const LIVE = "No ar: qualquer pessoa com o endereço vê os produtos escolhidos.";
const NONE_CHOSEN =
  "No ar, mas sem nenhum produto. Escolha em Produtos, abaixo, o que aparece.";
const NO_PRODUCT =
  "No ar, mas sem nenhum produto. Cadastre um produto e escolha mostrá-lo no catálogo.";
const RULE = "3 a 40 letras minúsculas, números ou hífen.";
const RULE_AND_WARNING = `${RULE} Ao salvar, o link antigo deixa de abrir o seu catálogo.`;

interface SetupOptions {
  enabled?: boolean;
  profile?: boolean;
  published?: boolean;
  shown?: string[];
  slug?: string;
}

function setupWith({
  enabled = true,
  profile = true,
  published = true,
  shown = [],
  slug = "loja",
}: SetupOptions = {}) {
  return {
    enabled,
    profile: profile
      ? {
          description: null,
          instagram: null,
          publicName: "Loja",
          published,
          slug,
          version: 2,
          whatsapp: null,
        }
      : null,
    publicOrigin: "https://catalogo.example",
    publishedProductIds: shown,
  };
}

const catalogBlock = () => screen.getByRole("region", { name: "Catálogo" });
/** The sentence of the state: the first live region of the block, beside its icon. */
const stateSentence = () =>
  within(catalogBlock()).getAllByRole("status")[0]?.textContent;
const mugSwitch = () =>
  screen.getByRole("switch", { name: "Mostrar Caneca no catálogo" });
const addressField = () =>
  screen.getByLabelText("Endereço") as HTMLInputElement;
const typeAddress = (value: string) =>
  fireEvent.change(addressField(), { target: { value } });
const addressHelp = () =>
  (addressField().getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join("");

async function renderPage() {
  render(<PublicCatalogPage />);
  await screen.findByRole("region", { name: "Produtos" });
}

beforeEach(() => {
  for (const mock of Object.values(server)) {
    mock.mockReset();
  }
  server.list.mockResolvedValue({ products: [{ id: MUG, name: "Caneca" }] });
  server.publishProducts.mockResolvedValue({ published: 1 });
  server.unpublishProducts.mockResolvedValue({ unpublished: 1 });
  server.saveProfile.mockResolvedValue({});
  server.workerAnswers.mockResolvedValue(true);
});
afterEach(cleanup);

describe("catálogo no ar sem produto", () => {
  it("com produto ativo e nenhum mostrado, manda escolher em Produtos; ao mostrar 1, volta a frase de sempre", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith())
      .mockResolvedValueOnce(setupWith({ shown: [MUG] }))
      .mockResolvedValueOnce(setupWith());
    await renderPage();
    expect(stateSentence()).toBe(NONE_CHOSEN);

    fireEvent.click(mugSwitch());
    await waitFor(() => expect(stateSentence()).toBe(LIVE));

    await waitFor(() =>
      expect(mugSwitch().hasAttribute("data-disabled")).toBe(false)
    );
    fireEvent.click(mugSwitch());
    await waitFor(() => expect(stateSentence()).toBe(NONE_CHOSEN));
  });

  it("sem nenhum produto ativo na loja, manda cadastrar", async () => {
    server.list.mockResolvedValue({ products: [] });
    server.setup.mockResolvedValue(setupWith());
    await renderPage();

    expect(stateSentence()).toBe(NO_PRODUCT);
  });

  it("não conta como mostrado o escolhido que já não está entre os ativos", async () => {
    server.setup.mockResolvedValue(setupWith({ shown: [ARCHIVED] }));
    await renderPage();

    expect(stateSentence()).toBe(NONE_CHOSEN);
  });

  it("fora do ar e fora do plano não mudam", async () => {
    server.setup.mockResolvedValueOnce(setupWith({ published: false }));
    await renderPage();
    expect(stateSentence()).toBe("Fora do ar: ninguém vê o catálogo.");
    cleanup();

    server.setup.mockResolvedValueOnce(setupWith({ enabled: false }));
    await renderPage();
    expect(stateSentence()).toBe(
      "Fora do ar. Seu plano não inclui o catálogo."
    );
  });

  it("com a releitura que falhou, não afirma que está sem produto; a leitura que dá certo volta a afirmar", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith())
      .mockRejectedValueOnce({ code: "INTERNAL_SERVER_ERROR" })
      .mockResolvedValueOnce(setupWith());
    await renderPage();

    fireEvent.click(mugSwitch());
    const retry = await screen.findByRole("button", {
      name: "Tentar novamente",
    });
    expect(stateSentence()).toBe(LIVE);

    fireEvent.click(retry);
    await waitFor(() => expect(stateSentence()).toBe(NONE_CHOSEN));
  });

  it("com o comando cortado e sem releitura, não afirma que está sem produto", async () => {
    server.setup.mockResolvedValue(setupWith());
    server.publishProducts.mockRejectedValue(new TypeError("Failed to fetch"));
    server.workerAnswers.mockResolvedValue(false);
    await renderPage();
    expect(stateSentence()).toBe(NONE_CHOSEN);

    fireEvent.click(mugSwitch());

    await waitFor(() => expect(stateSentence()).toBe(LIVE));
    expect(server.setup).toHaveBeenCalledTimes(1);
  });
});

describe("troca do endereço do catálogo", () => {
  it("endereço diferente do salvo ganha o aviso na ajuda do campo; voltar ao salvo, mesmo em maiúsculas, tira", async () => {
    server.setup.mockResolvedValue(setupWith());
    await renderPage();
    expect(addressHelp()).toBe(RULE);

    typeAddress("loja-nova");
    expect(addressHelp()).toBe(RULE_AND_WARNING);
    expect(
      screen
        .getByRole("button", { name: "Salvar alterações" })
        .getAttribute("aria-disabled")
    ).toBeNull();

    typeAddress("LOJA");
    expect(addressHelp()).toBe(RULE);

    typeAddress("");
    expect(addressHelp()).toBe(RULE_AND_WARNING);

    typeAddress("loja");
    expect(addressHelp()).toBe(RULE);
  });

  it("perfil novo não mostra o aviso", async () => {
    server.setup.mockResolvedValue(setupWith({ profile: false }));
    await renderPage();

    typeAddress("loja-nova");

    expect(addressHelp()).toBe(RULE);
  });

  it("depois de salvo o endereço novo, o aviso sai", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith())
      .mockResolvedValueOnce(setupWith({ slug: "loja-nova" }));
    await renderPage();
    typeAddress("loja-nova");
    expect(addressHelp()).toBe(RULE_AND_WARNING);

    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await screen.findByText("Perfil salvo.");
    await waitFor(() => expect(addressHelp()).toBe(RULE));
  });
});
