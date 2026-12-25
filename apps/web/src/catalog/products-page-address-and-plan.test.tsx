// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const archive = vi.fn();
const categoryList = vi.fn();
const productList = vi.fn();
const readPlan = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => readPlan() },
    category: { list: () => categoryList() },
    product: {
      archive: (input: unknown) => archive(input),
      list: (input: unknown) => productList(input),
    },
  },
}));

vi.mock("./product-import/product-import-dialog", () => ({
  ProductImportDialog: ({
    onEntered,
    open,
  }: {
    onEntered: () => void;
    open: boolean;
  }) =>
    open ? (
      <button onClick={onEntered} type="button">
        Cadastrar a planilha
      </button>
    ) : null,
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

import { TabPanelScope } from "../app-shell/screen-title";
import { browserConnection } from "../lib/browser-connection";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { planRead } from "../lib/plan-read";
import { ProductsPage } from "./products-page";

const organizationId = "org_1";
const NEAR_LIMIT = /Você usa 47 de 50 variantes no plano Free/;
const ARCHIVED = /“Jaqueta” arquivado/;
const PRODUCT_ADDRESS =
  "/products?produto=0199c2d0-0000-7000-8000-0000000000ff";

const jacket: ProductReadModel = {
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Jaqueta",
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};

const planWith = (variants: number) => ({
  limits: { goals: 1, images: 50, variants: 50 },
  state: "free",
  usage: { freeable: { products: 2 }, goals: 0, images: 0, variants },
});

function renderPage() {
  render(
    <StaticOrganizationProvider
      billingSelfService
      organization={{
        id: organizationId,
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
  return userEvent.setup();
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  planRead.clear();
  categoryList.mockResolvedValue({ categories: [] });
  productList.mockImplementation((input: { status?: string }) =>
    Promise.resolve({
      products: input.status === "archived" ? [] : [jacket],
    })
  );
  readPlan.mockResolvedValue(planWith(10));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("o endereço da tela de Produtos", { timeout: 30_000 }, () => {
  it("um produto que o servidor nega não oferece Tentar novamente", async () => {
    window.history.replaceState(null, "", PRODUCT_ADDRESS);
    productList.mockImplementation((input: { status?: string }) =>
      input.status === "all"
        ? Promise.reject(
            Object.assign(new Error("FORBIDDEN"), {
              code: "FORBIDDEN",
              defined: true,
            })
          )
        : Promise.resolve({ products: [jacket] })
    );

    renderPage();

    await screen.findByRole("alert");
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
  });

  it("?importar=1 sem conexão diz que precisa de conexão, sem abrir a importação", async () => {
    window.history.replaceState(null, "", "/products?importar=1");
    vi.spyOn(browserConnection, "isOnline").mockReturnValue(false);

    renderPage();

    expect(
      await screen.findByText("Importar planilha precisa de conexão.")
    ).toBeTruthy();
    // the button turns busy in the same render that starts opening the import, before its code arrives
    expect(
      screen
        .getByRole("button", { name: "Importar planilha" })
        .getAttribute("aria-busy")
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Cadastrar a planilha" })
    ).toBeNull();
  });
});

describe("o limite do plano Free na tela de Produtos", {
  timeout: 30_000,
}, () => {
  it("depois de importar, o aviso de limite perto aparece com o uso novo", async () => {
    const user = renderPage();
    await screen.findByRole("button", { name: "Editar Jaqueta" });
    await waitFor(() => expect(readPlan).toHaveBeenCalled());
    expect(screen.queryByText(NEAR_LIMIT)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Importar planilha" }));
    readPlan.mockResolvedValue(planWith(47));

    await user.click(
      await screen.findByRole("button", { name: "Cadastrar a planilha" })
    );

    expect(await screen.findByText(NEAR_LIMIT)).toBeTruthy();
  });

  it("'Ver arquivados' tira o aviso da ação anterior", async () => {
    readPlan.mockResolvedValue(planWith(47));
    archive.mockResolvedValue({
      changed: true,
      product: { ...jacket, status: "archived", version: 2 },
    });
    const user = renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
    await screen.findByText(ARCHIVED);

    await user.click(
      await screen.findByRole("link", { name: "Ver arquivados" })
    );

    await screen.findByText("Nenhum produto arquivado.");
    expect(screen.queryByText(ARCHIVED)).toBeNull();
  });
});
