// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  list: vi.fn(),
  publishProducts: vi.fn(),
  setPublished: vi.fn(),
  setup: vi.fn(),
  unpublishProducts: vi.fn(),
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
    product: { list: server.list },
    publicCatalog: {
      publishProducts: server.publishProducts,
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
const SHIRT = "1d2c3b4a-5e6f-4a7b-9c8d-0e1f2a3b4c5d";

function setupWith(published: boolean, shown: string[]) {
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
    publishedProductIds: shown,
  };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const productSwitch = (name: string) =>
  screen.getByRole("switch", { name: `Mostrar ${name} no catálogo` });

describe("o catálogo público depois de um comando", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    server.list.mockResolvedValue({
      products: [
        { id: SHIRT, name: "Camiseta" },
        { id: MUG, name: "Caneca" },
      ],
    });
    server.unpublishProducts.mockResolvedValue({ unpublished: 1 });
    server.setPublished.mockResolvedValue({});
  });
  afterEach(cleanup);

  it("o interruptor do produto só volta a responder quando a tela já mostra o que o servidor guardou", async () => {
    const reread = deferred<ReturnType<typeof setupWith>>();
    server.setup
      .mockResolvedValueOnce(setupWith(false, [SHIRT, MUG]))
      .mockReturnValueOnce(reread.promise);
    render(<PublicCatalogPage />);
    await waitFor(() => expect(productSwitch("Caneca")).toBeTruthy());
    expect(productSwitch("Caneca").getAttribute("aria-checked")).toBe("true");

    fireEvent.click(productSwitch("Caneca"));
    await screen.findByText("Produtos fora do catálogo.");

    // o aviso já saiu, mas a leitura nova ainda não chegou: um clique agora desligaria de novo o que já está desligado
    expect(
      productSwitch("Caneca").getAttribute("aria-disabled") === "true"
    ).toBe(true);
    expect(
      productSwitch("Camiseta").getAttribute("aria-disabled") === "true"
    ).toBe(true);

    reread.resolve(setupWith(false, [SHIRT]));
    await waitFor(() =>
      expect(
        productSwitch("Caneca").getAttribute("aria-disabled") === "true"
      ).toBe(false)
    );
    expect(productSwitch("Caneca").getAttribute("aria-checked")).toBe("false");
    expect(server.unpublishProducts).toHaveBeenCalledTimes(1);
  });

  it("o botão do catálogo espera a leitura nova para não mandar a versão velha do perfil", async () => {
    const reread = deferred<ReturnType<typeof setupWith>>();
    server.setup
      .mockResolvedValueOnce(setupWith(false, []))
      .mockReturnValueOnce(reread.promise);
    render(<PublicCatalogPage />);
    const turnOn = await screen.findByRole("button", {
      name: "Ligar catálogo",
    });
    fireEvent.click(turnOn);
    await screen.findByText("Catálogo ligado.");
    expect(
      (
        screen.getByRole("button", {
          name: "Ligar catálogo",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);

    reread.resolve(setupWith(true, []));
    const turnOff = await screen.findByRole("button", {
      name: "Desligar catálogo",
    });
    await waitFor(() =>
      expect((turnOff as HTMLButtonElement).disabled).toBe(false)
    );
  });
});
