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
const { publicCatalogErrorMessage } = await import("./public-catalog-errors");
const { PLAN_NOTICE_ID } = await import("./public-catalog-panels");

const ORG = "org-a";
const MUG = "7f3a9c1e-2b4d-4e6f-8a1b-3c5d7e9f0a12";
const SHIRT = "1d2c3b4a-5e6f-4a7b-9c8d-0e1f2a3b4c5d";

interface SetupOptions {
  enabled?: boolean;
  publicName?: string;
  published: boolean;
  shown: string[];
}

function setupWith({
  enabled = true,
  published,
  publicName = "Loja",
  shown,
}: SetupOptions) {
  return {
    enabled,
    profile: {
      description: null,
      instagram: null,
      publicName,
      published,
      slug: "loja",
      version: 2,
      whatsapp: null,
    },
    publicOrigin: "https://catalogo.example",
    publishedProductIds: shown,
  };
}

const productSwitch = (name: string) =>
  screen.getByRole("switch", { name: `Mostrar ${name} no catálogo` });

const catalogBlock = () => screen.getByRole("region", { name: "Catálogo" });
const productsBlock = () => screen.getByRole("region", { name: "Produtos" });

function alertsIn(block: HTMLElement) {
  return within(block)
    .queryAllByRole("alert")
    .map((alert) => alert.textContent);
}

function noticesIn(block: HTMLElement) {
  return within(block)
    .queryAllByRole("status")
    .map((status) => status.textContent);
}

async function renderPage() {
  render(<PublicCatalogPage />);
  await screen.findByRole("region", { name: "Produtos" });
}

describe("o catálogo público: interruptor, produtos e plano", () => {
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
    server.publishProducts.mockResolvedValue({ published: 1 });
    server.unpublishProducts.mockResolvedValue({ unpublished: 1 });
    server.setPublished.mockResolvedValue({});
  });
  afterEach(cleanup);

  it("Ligar catálogo manda a versão do perfil e published: true; a página é lida de novo", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith({ published: false, shown: [] }))
      .mockResolvedValueOnce(setupWith({ published: true, shown: [] }));
    await renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Ligar catálogo" }));

    await waitFor(() =>
      expect(noticesIn(catalogBlock())).toContain("Catálogo ligado.")
    );
    expect(server.setPublished).toHaveBeenCalledTimes(1);
    expect(server.setPublished).toHaveBeenCalledWith({
      expectedVersion: 2,
      organizationId: ORG,
      published: true,
    });
    await screen.findByRole("button", { name: "Desligar catálogo" });
    expect(server.setup).toHaveBeenCalledTimes(2);
  });

  it("Desligar catálogo manda published: false e diz que o catálogo foi desligado", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith({ published: true, shown: [] }))
      .mockResolvedValueOnce(setupWith({ published: false, shown: [] }));
    await renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Desligar catálogo" }));

    await waitFor(() =>
      expect(noticesIn(catalogBlock())).toContain("Catálogo desligado.")
    );
    expect(server.setPublished).toHaveBeenCalledTimes(1);
    expect(server.setPublished).toHaveBeenCalledWith({
      expectedVersion: 2,
      organizationId: ORG,
      published: false,
    });
    await screen.findByRole("button", { name: "Ligar catálogo" });
    expect(server.setup).toHaveBeenCalledTimes(2);
  });

  it("Mostrar todos e Tirar todos mandam todos os produtos ativos à mutação certa", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith({ published: false, shown: [] }))
      .mockResolvedValueOnce(
        setupWith({ published: false, shown: [SHIRT, MUG] })
      )
      .mockResolvedValueOnce(setupWith({ published: false, shown: [] }));
    await renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Mostrar todos" }));
    await waitFor(() =>
      expect(noticesIn(productsBlock())).toContain("Produtos no catálogo.")
    );
    expect(server.publishProducts).toHaveBeenCalledTimes(1);
    expect(server.publishProducts).toHaveBeenCalledWith({
      organizationId: ORG,
      productIds: [SHIRT, MUG],
    });
    expect(server.unpublishProducts).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(productSwitch("Caneca").getAttribute("aria-checked")).toBe("true")
    );
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Tirar todos" })
          .hasAttribute("disabled")
      ).toBe(false)
    );

    fireEvent.click(screen.getByRole("button", { name: "Tirar todos" }));
    await waitFor(() =>
      expect(noticesIn(productsBlock())).toContain("Produtos fora do catálogo.")
    );
    expect(server.unpublishProducts).toHaveBeenCalledTimes(1);
    expect(server.unpublishProducts).toHaveBeenCalledWith({
      organizationId: ORG,
      productIds: [SHIRT, MUG],
    });
    expect(server.publishProducts).toHaveBeenCalledTimes(1);
  });

  it("o interruptor de um produto manda só o id dele; com todos já no catálogo, o botão Mostrar todos fica desligado", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith({ published: false, shown: [MUG] }))
      .mockResolvedValueOnce(
        setupWith({ published: false, shown: [MUG, SHIRT] })
      );
    await renderPage();

    fireEvent.click(productSwitch("Camiseta"));
    await waitFor(() =>
      expect(noticesIn(productsBlock())).toContain("Produtos no catálogo.")
    );
    expect(server.publishProducts).toHaveBeenCalledTimes(1);
    expect(server.publishProducts).toHaveBeenCalledWith({
      organizationId: ORG,
      productIds: [SHIRT],
    });
    await waitFor(() =>
      expect(productSwitch("Camiseta").getAttribute("aria-checked")).toBe(
        "true"
      )
    );

    const showAll = screen.getByRole("button", { name: "Mostrar todos" });
    expect(showAll.hasAttribute("disabled")).toBe(true);
    fireEvent.click(showAll);
    expect(server.publishProducts).toHaveBeenCalledTimes(1);
    expect(server.unpublishProducts).not.toHaveBeenCalled();
  });

  it("mudar um produto não apaga o que foi digitado no perfil", async () => {
    server.setup
      .mockResolvedValueOnce(setupWith({ published: false, shown: [SHIRT] }))
      .mockResolvedValueOnce(setupWith({ published: false, shown: [] }));
    await renderPage();
    const name = screen.getByLabelText("Nome público") as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Nome novo" } });
    expect(name.value).toBe("Nome novo");

    fireEvent.click(productSwitch("Camiseta"));
    await waitFor(() =>
      expect(noticesIn(productsBlock())).toContain("Produtos fora do catálogo.")
    );
    await waitFor(() =>
      expect(productSwitch("Camiseta").getAttribute("aria-checked")).toBe(
        "false"
      )
    );

    expect(server.setup).toHaveBeenCalledTimes(2);
    expect(
      (screen.getByLabelText("Nome público") as HTMLInputElement).value
    ).toBe("Nome novo");
    const save = screen.getByRole("button", { name: "Salvar alterações" });
    expect(save.getAttribute("aria-disabled")).toBeNull();
    expect(save.hasAttribute("disabled")).toBe(false);
  });

  it("a falha do interruptor aparece só no bloco do catálogo, a página é lida de novo e o campo não mexido mostra o do servidor", async () => {
    const refusal = Object.assign(new Error("recusado"), { code: "CONFLICT" });
    const message = publicCatalogErrorMessage(refusal, "switch");
    expect(message).not.toBe("");
    server.setPublished.mockRejectedValue(refusal);
    server.setup
      .mockResolvedValueOnce(setupWith({ published: false, shown: [SHIRT] }))
      .mockResolvedValueOnce(
        setupWith({
          publicName: "Loja no servidor",
          published: false,
          shown: [SHIRT],
        })
      );
    await renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Ligar catálogo" }));

    await waitFor(() => expect(alertsIn(catalogBlock())).toContain(message));
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Ligar catálogo" })
          .hasAttribute("disabled")
      ).toBe(false)
    );
    expect(server.setPublished).toHaveBeenCalledTimes(1);
    expect(alertsIn(productsBlock())).toEqual([""]);
    expect(noticesIn(productsBlock())).toEqual([""]);
    expect(screen.getAllByText(message)).toHaveLength(1);
    expect(screen.queryByText("Perfil salvo.")).toBeNull();
    expect(screen.queryByText("Catálogo ligado.")).toBeNull();
    expect(
      (screen.getByLabelText("Nome público") as HTMLInputElement).value
    ).toBe("Loja no servidor");
  });

  it("no plano sem catálogo a página avisa, o salvar do perfil lê o aviso e não chama o servidor, e o produto já escolhido ainda sai", async () => {
    server.setup
      .mockResolvedValueOnce(
        setupWith({ enabled: false, published: false, shown: [MUG] })
      )
      .mockResolvedValueOnce(
        setupWith({ enabled: false, published: false, shown: [] })
      );
    await renderPage();

    const notice = screen.getByText("Plano sem catálogo público.");
    expect(notice.closest("[role='status']")?.id).toBe(PLAN_NOTICE_ID);

    fireEvent.change(screen.getByLabelText("Nome público"), {
      target: { value: "Nome novo" },
    });
    const save = screen.getByRole("button", { name: "Salvar alterações" });
    expect(save.getAttribute("aria-disabled")).toBe("true");
    expect(save.getAttribute("aria-describedby")).toBe(PLAN_NOTICE_ID);
    fireEvent.click(save);
    fireEvent.submit(save.closest("form") as HTMLFormElement);
    expect(server.saveProfile).not.toHaveBeenCalled();
    expect(
      (screen.getByLabelText("Nome público") as HTMLInputElement).value
    ).toBe("Nome novo");

    fireEvent.click(productSwitch("Caneca"));
    await waitFor(() =>
      expect(server.unpublishProducts).toHaveBeenCalledWith({
        organizationId: ORG,
        productIds: [MUG],
      })
    );
    await waitFor(() =>
      expect(noticesIn(productsBlock())).toContain("Produtos fora do catálogo.")
    );
    expect(server.publishProducts).not.toHaveBeenCalled();
  });
});
