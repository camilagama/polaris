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
  saveProfile: vi.fn(),
  setup: vi.fn(),
  unpublishProducts: vi.fn(),
}));

const connection = vi.hoisted(() => ({
  workerAnswers: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
  workerAnswers: connection.workerAnswers,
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
const SHORT_TEXT =
  "Algum produto já não está disponível (arquivado ou removido).";
const FULL_TEXT = `${SHORT_TEXT} A lista foi atualizada.`;
const UPDATED_LIST = "A lista foi atualizada";
const LOAD_FAILED = /Não foi possível carregar/;
const NO_ANSWER = new TypeError("Failed to fetch");

const unavailable = () =>
  Object.assign(new Error("product_unavailable"), {
    code: "CONFLICT",
    data: { reason: "public_catalog_product_unavailable" },
    status: 409,
  });

const setupResponse = () => ({
  enabled: true,
  profile: {
    description: null,
    instagram: null,
    publicName: "Loja do Zé",
    published: false,
    slug: "loja",
    version: 2,
    whatsapp: null,
  },
  publicOrigin: "https://catalogo.example",
  publishedProductIds: [MUG],
});

async function refuseProduct() {
  render(<PublicCatalogPage />);
  const toggle = await screen.findByRole("switch", {
    name: "Mostrar Caneca no catálogo",
  });
  fireEvent.click(toggle);
  await waitFor(() => expect(server.unpublishProducts).toHaveBeenCalled());
}

const bodyText = () => document.body.textContent ?? "";

describe("a recusa de produto indisponível e a releitura da lista", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    connection.workerAnswers.mockReset();
    connection.workerAnswers.mockResolvedValue(true);
    server.list.mockResolvedValue({ products: [{ id: MUG, name: "Caneca" }] });
    server.unpublishProducts.mockRejectedValue(unavailable());
    server.saveProfile.mockResolvedValue({});
  });
  afterEach(cleanup);

  it("releitura sem conexão: só a primeira parte da frase, sem dizer que a lista foi atualizada", async () => {
    server.setup
      .mockResolvedValueOnce(setupResponse())
      .mockRejectedValue(NO_ANSWER);
    connection.workerAnswers.mockResolvedValue(false);

    await refuseProduct();

    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(bodyText()).toContain(SHORT_TEXT));
    expect(bodyText()).not.toContain(UPDATED_LIST);
  });

  it("releitura concluída: a frase completa de hoje", async () => {
    server.setup.mockResolvedValue(setupResponse());

    await refuseProduct();

    await waitFor(() => expect(bodyText()).toContain(FULL_TEXT));
    expect(server.setup).toHaveBeenCalledTimes(2);
  });

  it("durante a releitura a frase da lista atualizada ainda não aparece", async () => {
    let finishRead: (value: unknown) => void = () => undefined;
    server.setup.mockResolvedValueOnce(setupResponse()).mockReturnValueOnce(
      new Promise((resolve) => {
        finishRead = resolve;
      })
    );

    await refuseProduct();

    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));
    expect(bodyText()).not.toContain(UPDATED_LIST);
    expect(
      screen
        .getByRole("switch", { name: "Mostrar Caneca no catálogo" })
        .getAttribute("aria-disabled")
    ).toBe("true");

    finishRead(setupResponse());

    await waitFor(() => expect(bodyText()).toContain(FULL_TEXT));
  });

  it("releitura que falhou por outro motivo: o aviso de falha de carga fica no lugar", async () => {
    server.setup
      .mockResolvedValueOnce(setupResponse())
      .mockRejectedValue(new Error("boom"));

    await refuseProduct();

    await waitFor(() => expect(screen.queryByText(LOAD_FAILED)).not.toBeNull());
    expect(bodyText()).not.toContain(UPDATED_LIST);
    expect(bodyText()).not.toContain(SHORT_TEXT);
  });

  it("perfil salvo durante a releitura: o aviso adiado de produto não sobrescreve a confirmação", async () => {
    let finishRead: (value: unknown) => void = () => undefined;
    server.setup
      .mockResolvedValueOnce(setupResponse())
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishRead = resolve;
        })
      )
      .mockResolvedValue(setupResponse());

    await refuseProduct();
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));

    fireEvent.change(screen.getByLabelText("Nome público"), {
      target: { value: "Loja da Ana" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await screen.findByText("Perfil salvo.");
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(3));

    const mug = () =>
      screen.getByRole("switch", { name: "Mostrar Caneca no catálogo" });
    expect(mug().getAttribute("aria-checked")).toBe("true");
    await act(() => {
      finishRead({ ...setupResponse(), publishedProductIds: [] });
      return Promise.resolve();
    });
    await waitFor(() =>
      expect(mug().getAttribute("aria-checked")).toBe("false")
    );
    await act(() => Promise.resolve());

    expect(screen.queryByText("Perfil salvo.")).not.toBeNull();
    expect(bodyText()).not.toContain(SHORT_TEXT);
  });
});
