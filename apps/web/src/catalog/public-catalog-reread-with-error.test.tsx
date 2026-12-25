// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserConnection } from "../lib/browser-connection";

const server = vi.hoisted(() => ({
  list: vi.fn(),
  publish: vi.fn(),
  setup: vi.fn(),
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
      publishProducts: server.publish,
      setPublished: vi.fn(),
      setup: server.setup,
      unpublishProducts: vi.fn(),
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

const SETUP = {
  enabled: true,
  profile: null,
  publicOrigin: "https://catalogo.example",
  publishedProductIds: [],
};
const LOAD_ERROR = /Não foi possível carregar o catálogo/;

const serverError = { code: "INTERNAL_SERVER_ERROR" };
const skeleton = () => document.querySelector("[data-catalog-skeleton]");
const loadedPage = () => screen.queryByLabelText("Nome público");

/** The connection of the tab: the screen's own hook sees it drop and come back. */
let up = true;
const listeners = new Set<() => void>();

function connection(online: boolean) {
  return act(async () => {
    up = online;
    for (const listener of listeners) {
      listener();
    }
    await Promise.resolve();
  });
}

async function dropAndReturn() {
  await connection(false);
  await connection(true);
}

async function openPage() {
  let view: ReturnType<typeof render> | undefined;
  await act(async () => {
    view = await Promise.resolve(render(<PublicCatalogPage />));
  });
  return view as ReturnType<typeof render>;
}

describe("Catálogo público, o que a volta da conexão lê", () => {
  beforeEach(() => {
    server.setup.mockReset();
    server.list.mockReset();
    server.setup.mockResolvedValue(SETUP);
    server.list.mockResolvedValue({ products: [] });
    up = true;
    listeners.clear();
    vi.spyOn(browserConnection, "isOnline").mockImplementation(() => up);
    vi.spyOn(browserConnection, "subscribe").mockImplementation((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    });
    // no answer of the probe: a read with no answer counts as offline
    vi.spyOn(browserConnection, "probeNow").mockResolvedValue("offline");
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("com o erro do servidor e nada lido, a queda e volta lê uma vez e mostra a página", async () => {
    server.setup.mockRejectedValueOnce(serverError);
    await openPage();
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();

    await dropAndReturn();

    expect(server.setup).toHaveBeenCalledTimes(2);
    expect(loadedPage()).not.toBeNull();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });

  it("com o erro do servidor e sem queda, não lê sozinha", async () => {
    server.setup.mockRejectedValue(serverError);
    const view = await openPage();

    await act(async () => {
      view.rerender(<PublicCatalogPage />);
      await new Promise<void>((done) => setImmediate(done));
    });

    expect(server.setup).toHaveBeenCalledTimes(1);
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();
  });

  it("a releitura depois do erro mostra o esqueleto no lugar do aviso", async () => {
    server.setup.mockRejectedValueOnce(serverError);
    await openPage();
    server.setup.mockReturnValueOnce(new Promise(() => undefined));

    await dropAndReturn();

    expect(skeleton()).not.toBeNull();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });

  it("sem conexão, erro do servidor na volta e outra queda: a leitura que dá certo não deixa o aviso", async () => {
    server.setup
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(serverError);
    await openPage();
    await dropAndReturn();
    expect(screen.getByText(LOAD_ERROR)).toBeTruthy();

    await dropAndReturn();

    expect(loadedPage()).not.toBeNull();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });

  it("com a página lida e a releitura com erro, a queda e volta não lê de novo", async () => {
    server.setup.mockResolvedValueOnce(SETUP).mockRejectedValue(serverError);
    server.list.mockResolvedValue({
      products: [{ id: "product-a", name: "Caneca" }],
    });
    server.publish.mockResolvedValue({ published: 1 });
    await openPage();
    await act(async () => {
      await Promise.resolve(
        fireEvent.click(
          screen.getByRole("switch", { name: "Mostrar Caneca no catálogo" })
        )
      );
    });
    expect(await screen.findByText(LOAD_ERROR)).toBeTruthy();

    await dropAndReturn();

    expect(server.setup).toHaveBeenCalledTimes(2);
  });

  it("com a página lida, a queda e volta não lê de novo", async () => {
    await openPage();

    await dropAndReturn();

    expect(server.setup).toHaveBeenCalledTimes(1);
  });
});
