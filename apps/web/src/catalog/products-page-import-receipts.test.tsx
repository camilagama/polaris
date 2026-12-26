// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const productList = vi.fn();
const categoryList = vi.fn();
const readPlan = vi.fn();
const connection = vi.hoisted(() => ({ online: true }));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: (input: unknown) => readPlan(input) },
    category: {
      list: (input: unknown, options?: unknown) => categoryList(input, options),
    },
    product: {
      list: (input: unknown, options?: unknown) => productList(input, options),
    },
  },
}));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));
vi.mock("../lib/browser-connection", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../lib/browser-connection")>();
  return {
    ...original,
    browserConnection: {
      ...original.browserConnection,
      isOnline: () => connection.online,
    },
    useConnectionOnline: () => connection.online,
  };
});

import { TabPanelScope } from "../app-shell/screen-title";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductsPage } from "./products-page";

const RECEIPTS = { name: /^Dar entrada em produtos que já existem/ };
const PRODUCTS = { name: /^Cadastrar produtos novos/ };
const DIALOG = { name: "Importar planilha" };
const OFFLINE_REASON = "Importar planilha precisa de conexão.";

function renderPage() {
  render(
    <StaticOrganizationProvider
      organization={{
        id: "org_1",
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <TabPanelScope>
        <ProductsPage />
      </TabPanelScope>
    </StaticOrganizationProvider>
  );
}

const openAddress = (search: string) =>
  window.history.replaceState(null, "", `/products${search}`);

// The first import of the dialog transforms and runs its whole module graph, which takes about as long as the whole wait for the dialog: it happens before the tests, so that wait measures the screen.
beforeAll(async () => {
  await import("./product-import/product-import-dialog");
});

beforeEach(() => {
  connection.online = true;
  productList.mockImplementation(() => Promise.resolve({ products: [] }));
  categoryList.mockImplementation(() => Promise.resolve({ categories: [] }));
  readPlan.mockImplementation(() => Promise.reject(new Error("no plan")));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  openAddress("");
});

describe("o endereço /products?importar=entrada", () => {
  it("abre o diálogo já em Dar entrada em produtos que já existem, sem arquivo, e a troca para Cadastrar funciona", async () => {
    openAddress("?importar=entrada");
    renderPage();
    await screen.findByRole("dialog", DIALOG);
    const receipts = await screen.findByRole("radio", RECEIPTS);
    await waitFor(() =>
      expect(receipts.getAttribute("aria-checked")).toBe("true")
    );
    expect(
      screen.getByRole("radio", PRODUCTS).getAttribute("aria-checked")
    ).toBe("false");
    expect(
      screen
        .getByRole("button", { name: "Ver a prévia" })
        .getAttribute("aria-disabled")
    ).toBe("true");

    await userEvent.click(screen.getByRole("radio", PRODUCTS));
    await waitFor(() =>
      expect(
        screen.getByRole("radio", PRODUCTS).getAttribute("aria-checked")
      ).toBe("true")
    );
  });

  it("?importar=1 continua abrindo em Cadastrar produtos novos", async () => {
    openAddress("?importar=1");
    renderPage();
    await screen.findByRole("dialog", DIALOG);
    const products = await screen.findByRole("radio", PRODUCTS);
    expect(products.getAttribute("aria-checked")).toBe("true");
    expect(
      screen.getByRole("radio", RECEIPTS).getAttribute("aria-checked")
    ).toBe("false");
  });

  it("depois de Cancelar, o botão Importar planilha do título abre em Cadastrar produtos novos", async () => {
    openAddress("?importar=entrada");
    renderPage();
    await screen.findByRole("dialog", DIALOG);
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await userEvent.click(
      screen.getByRole("button", { name: "Importar planilha" })
    );
    await screen.findByRole("dialog", DIALOG);
    expect(
      (await screen.findByRole("radio", PRODUCTS)).getAttribute("aria-checked")
    ).toBe("true");
  });

  it("Esc guarda a escolha de entrada e o botão do título reabre como ficou", async () => {
    openAddress("?importar=entrada");
    renderPage();
    await screen.findByRole("dialog", DIALOG);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await userEvent.click(
      screen.getByRole("button", { name: "Importar planilha" })
    );
    await screen.findByRole("dialog", DIALOG);
    expect(
      (await screen.findByRole("radio", RECEIPTS)).getAttribute("aria-checked")
    ).toBe("true");
  });

  it("sem conexão diz o mesmo que ?importar=1 e não abre o diálogo", async () => {
    connection.online = false;
    openAddress("?importar=entrada");
    renderPage();
    expect(await screen.findAllByText(OFFLINE_REASON)).not.toHaveLength(0);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("não escreve o valor do endereço na tela", async () => {
    openAddress("?importar=entrada");
    renderPage();
    await screen.findByRole("dialog", DIALOG);
    expect(screen.queryByText("entrada")).toBeNull();
    expect(screen.queryByText("importar=entrada")).toBeNull();
    // the screen says "entrada" in two phrases of its own; anywhere else it is the value of the address
    const words = (document.body.textContent ?? "")
      .replaceAll("Dar entrada", "")
      .replaceAll("dá entrada", "");
    expect(words).not.toContain("entrada");
  });
});
