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
import type { ProductImportDialogProps } from "./product-import/product-import-dialog";

const api = vi.hoisted(() => ({ products: vi.fn(), session: vi.fn() }));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: {
      getVariants: () => Promise.resolve({ variants: [] }),
      list: api.products,
    },
  },
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserSessionLookup: {
    forget: () => undefined,
    lastUserId: () => "user-a",
    read: api.session,
  },
  useConnectionOnline: () => true,
}));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
// the end of an import: the rows are already on the server, and the person leaves by one of the dialog's ways out
vi.mock("./product-import/product-import-dialog", async () => {
  const { useCallback } = await import("react");
  return {
    ProductImportDialog: ({
      onClose,
      onEntered,
      onShowProducts,
      open,
    }: ProductImportDialogProps) => {
      const show = useCallback(() => {
        onEntered();
        onShowProducts(1);
      }, [onEntered, onShowProducts]);
      return open ? (
        <>
          <button onClick={show} type="button">
            Ver os produtos
          </button>
          <button onClick={onClose} type="button">
            Fechar
          </button>
        </>
      ) : null;
    },
  };
});

import { useAddress } from "../app-shell/address";
import { TabPanelScope } from "../app-shell/screen-title";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { ProductsPage } from "./products-page";

const organizationId = "0199c2d0-0000-7000-8000-00000000a001";

const product = (n: number, name: string): ProductReadModel => ({
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: `0199c2d0-0000-7000-8000-00000000002${n}`,
  name,
  organizationId,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
});
const jacket = product(1, "Casaco");
const boot = product(2, "Bota");

const SCROLLED = 480;
const SEARCH = "Casaco";
const IMPORTED_ROW = "Mais ações para Bota";

function Routes() {
  const { pathname } = useAddress();
  return pathname === "/products" ? (
    <TabPanelScope>
      <ProductsPage />
    </TabPanelScope>
  ) : (
    <p>Outra tela</p>
  );
}

const searchBox = () =>
  screen.getByRole("searchbox", { name: "Buscar produto" }) as HTMLInputElement;

/** A search that does not find what the spreadsheet is going to create, and the dialog of the import open. */
async function searchAndOpenImport() {
  const user = userEvent.setup();
  render(
    <StaticOrganizationProvider
      organization={{
        id: organizationId,
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <Routes />
    </StaticOrganizationProvider>
  );
  await screen.findByRole("button", { name: "Mais ações para Casaco" });
  await user.type(searchBox(), SEARCH);
  await user.click(screen.getByRole("button", { name: "Importar planilha" }));
  await screen.findByRole("button", { name: "Ver os produtos" });
  api.products.mockResolvedValue({ products: [jacket, boot] });
  return user;
}

async function showImported(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Ver os produtos" }));
  await screen.findByText("1 produto importado.");
}

// the whole screen in a DOM is slow on a loaded machine
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  window.scrollTo(0, 0);
  window.sessionStorage.clear();
  window.history.pushState(null, "", "/products");
  api.products.mockReset().mockResolvedValue({ products: [jacket] });
  api.session.mockReset().mockResolvedValue({
    body: { user: { email: "a@b.c", id: "user-a" } },
    status: 200,
  });
});

afterEach(cleanup);

describe("Produtos: a busca não esconde o que a planilha criou", () => {
  it('"Ver os produtos" limpa a busca e mostra os novos', async () => {
    const user = await searchAndOpenImport();

    await showImported(user);

    expect(searchBox().value).toBe("");
    expect(
      await screen.findByRole("button", { name: IMPORTED_ROW })
    ).toBeTruthy();
  });

  it("fechar de outro jeito mantém a busca, e só Ver os produtos a limpa", async () => {
    const user = await searchAndOpenImport();

    await user.click(screen.getByRole("button", { name: "Fechar" }));
    expect(searchBox().value).toBe(SEARCH);

    await user.click(screen.getByRole("button", { name: "Importar planilha" }));
    await showImported(user);
    expect(searchBox().value).toBe("");
  });

  it("voltar de outra tela depois disso não traz a busca antiga", async () => {
    const user = await searchAndOpenImport();
    await showImported(user);
    await screen.findByRole("button", { name: IMPORTED_ROW });

    window.scrollTo(0, SCROLLED);
    await user.click(
      document.querySelector<HTMLElement>(
        `[data-product-id="${boot.id}"] [data-row-open]`
      ) as HTMLElement
    );
    await screen.findByRole("dialog");
    await user.click(screen.getByRole("link", { name: "Ver estoque" }));
    await screen.findByText("Outra tela");
    window.history.back();
    await screen.findByRole("heading", { name: "Produtos" });

    await screen.findByRole("button", { name: IMPORTED_ROW });
    await waitFor(() => expect(searchBox().value).toBe(""));
    await waitFor(() => expect(window.scrollY).toBe(SCROLLED));
  });
});
