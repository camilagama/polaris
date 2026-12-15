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
      saveProfile: server.saveProfile,
      setup: server.setup,
      unpublishProducts: server.unpublishProducts,
    },
  },
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { PublicCatalogPage } = await import("./public-catalog-page");

const MUG = "7f3a9c1e-2b4d-4e6f-8a1b-3c5d7e9f0a12";
const SHORT_TEXT =
  "Algum produto já não está disponível (arquivado ou removido).";
const FIELD_SUMMARY = "O perfil não foi salvo. Corrija o campo indicado acima.";

const unavailable = () =>
  Object.assign(new Error("product_unavailable"), {
    code: "CONFLICT",
    data: { reason: "public_catalog_product_unavailable" },
    status: 409,
  });

function setupResponse(publishedProductIds: string[]) {
  return {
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
    publishedProductIds,
  };
}

function productsNamed(name: string) {
  return { products: [{ id: MUG, name }] };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const bodyText = () => document.body.textContent ?? "";

async function refuseProduct() {
  render(<PublicCatalogPage />);
  const toggle = await screen.findByRole("switch", {
    name: "Mostrar Caneca no catálogo",
  });
  fireEvent.click(toggle);
  await waitFor(() => expect(server.unpublishProducts).toHaveBeenCalled());
}

function signalOf(call: number, mock: typeof server.setup) {
  const options = mock.mock.calls[call]?.[1] as
    | { signal?: AbortSignal }
    | undefined;
  return options?.signal;
}

describe("a leitura antiga do catálogo público não troca a mais nova", () => {
  beforeEach(() => {
    for (const mock of Object.values(server)) {
      mock.mockReset();
    }
    server.list.mockResolvedValue(productsNamed("Caneca"));
    server.unpublishProducts.mockRejectedValue(unavailable());
    server.saveProfile.mockResolvedValue({});
  });
  afterEach(cleanup);

  it("duas leituras em curso, a antiga responde por último: a tela fica com a mais nova", async () => {
    const lateSetup = deferred<ReturnType<typeof setupResponse>>();
    const lateList = deferred<ReturnType<typeof productsNamed>>();
    server.setup
      .mockResolvedValueOnce(setupResponse([MUG]))
      .mockReturnValueOnce(lateSetup.promise)
      .mockResolvedValue(setupResponse([MUG]));
    server.list
      .mockResolvedValueOnce(productsNamed("Caneca"))
      .mockReturnValueOnce(lateList.promise)
      .mockResolvedValue(productsNamed("Caneca"));

    await refuseProduct();
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));

    fireEvent.change(screen.getByLabelText("Nome público"), {
      target: { value: "Loja da Ana" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await screen.findByText("Perfil salvo.");
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(3));
    await waitFor(() =>
      expect(
        screen
          .getByRole("switch", { name: "Mostrar Caneca no catálogo" })
          .getAttribute("aria-checked")
      ).toBe("true")
    );

    await act(async () => {
      lateSetup.resolve(setupResponse([]));
      lateList.resolve(productsNamed("Caneca antiga"));
      await Promise.all([lateSetup.promise, lateList.promise]);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });

    const mug = screen.getByRole("switch", {
      name: "Mostrar Caneca no catálogo",
    });
    expect(mug.getAttribute("aria-checked")).toBe("true");
    expect(
      screen.queryByRole("switch", {
        name: "Mostrar Caneca antiga no catálogo",
      })
    ).toBeNull();
  });

  it("sair da tela durante a espera cancela as duas leituras e não chama mais nada", async () => {
    server.setup.mockReturnValue(new Promise(() => undefined));
    server.list.mockReturnValue(new Promise(() => undefined));

    const { unmount } = render(<PublicCatalogPage />);
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(1));
    const setupSignal = signalOf(0, server.setup);
    const listSignal = (
      server.list.mock.calls[0]?.[1] as { signal?: AbortSignal } | undefined
    )?.signal;
    expect(setupSignal?.aborted).toBe(false);
    expect(listSignal?.aborted).toBe(false);

    unmount();

    await waitFor(() => expect(setupSignal?.aborted).toBe(true));
    await waitFor(() => expect(listSignal?.aborted).toBe(true));
    expect(server.setup).toHaveBeenCalledTimes(1);
    expect(server.list).toHaveBeenCalledTimes(1);
  });

  it("a recusa local do perfil conta como ação nova: a resposta atrasada da ação anterior não troca a mensagem", async () => {
    const lateSetup = deferred<ReturnType<typeof setupResponse>>();
    server.setup
      .mockResolvedValueOnce(setupResponse([MUG]))
      .mockReturnValueOnce(lateSetup.promise);

    await refuseProduct();
    await waitFor(() => expect(server.setup).toHaveBeenCalledTimes(2));

    fireEvent.change(screen.getByLabelText("Endereço"), {
      target: { value: "ab" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
    await screen.findByText(FIELD_SUMMARY);
    expect(server.saveProfile).not.toHaveBeenCalled();

    await act(async () => {
      lateSetup.resolve(setupResponse([MUG]));
      await lateSetup.promise;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });
    expect(server.setup).toHaveBeenCalledTimes(2);

    expect(screen.queryByText(FIELD_SUMMARY)).not.toBeNull();
    expect(bodyText()).not.toContain(SHORT_TEXT);
  });
});
