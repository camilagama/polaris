// @vitest-environment happy-dom
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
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

const chunk = vi.hoisted(() => ({
  arrive: (): void => undefined,
  waiting: Promise.resolve(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: { list: () => Promise.resolve({ products: [] }) },
  },
}));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));
vi.mock("./product-import/product-import-dialog", async (importOriginal) => {
  await chunk.waiting;
  return importOriginal();
});

import { TabPanelScope } from "../app-shell/screen-title";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductsPage } from "./products-page";

const RECEIPTS = { name: /^Dar entrada em produtos que já existem/ };
const PRODUCTS = { name: /^Cadastrar produtos novos/ };

// The first import of the real dialog transforms and runs its whole module graph, which takes about as long as the whole wait for the dialog: it happens before the test, so that wait measures the screen.
beforeAll(async () => {
  await vi.importActual("./product-import/product-import-dialog");
}, 60_000);

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  chunk.waiting = new Promise<void>((resolve) => {
    chunk.arrive = resolve;
  });
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/products?importar=entrada");
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/products");
});

describe("segundo toque em Importar planilha com a entrada de estoque carregando", {
  timeout: 30_000,
}, () => {
  it("não troca o modo: o diálogo abre em entrada de estoque, não em produtos novos", async () => {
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
    const button = await screen.findByRole("button", {
      name: "Importar planilha",
    });
    await waitFor(() => expect(button.getAttribute("aria-busy")).toBe("true"));
    expect(screen.queryByRole("dialog")).toBeNull();

    await userEvent.click(button);
    chunk.arrive();

    await screen.findByRole("dialog", { name: "Importar planilha" });
    const receipts = await screen.findByRole("radio", RECEIPTS);
    await waitFor(() =>
      expect(receipts.getAttribute("aria-checked")).toBe("true")
    );
    expect(
      screen.getByRole("radio", PRODUCTS).getAttribute("aria-checked")
    ).toBe("false");
  });
});
