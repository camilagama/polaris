// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  render,
  screen,
  waitFor,
  within,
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

/** The download of the import's code, held until the test lets it arrive or fail. */
const chunk = vi.hoisted(() => ({
  arrive: (): void => undefined,
  fail: (): void => undefined,
  loads: 0,
  waiting: Promise.resolve(),
}));
const api = vi.hoisted(() => ({ list: vi.fn() }));

vi.mock("@/ui/use-lazy-dialog", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/ui/use-lazy-dialog")>();
  return {
    useLazyDialog: <Props,>(
      load: Parameters<typeof real.useLazyDialog<Props>>[0],
      onLoadFailed: () => void
    ) =>
      real.useLazyDialog<Props>(async () => {
        chunk.loads += 1;
        await chunk.waiting;
        return await load();
      }, onLoadFailed),
  };
});
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: {
      ...api,
      getVariants: () => Promise.resolve({ variants: [] }),
    },
  },
}));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));
// `isOnline` too: the images read what this file does not answer, and a refused request would mark the tab offline for the next test
vi.mock("../lib/browser-connection", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("../lib/browser-connection")>();
  return {
    ...real,
    browserConnection: { ...real.browserConnection, isOnline: () => true },
    useConnectionOnline: () => true,
  };
});

import { TabPanelScope } from "../app-shell/screen-title";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { CatalogProductsScreen } from "./catalog-products-screen";
import { ProductsPage } from "./products-page";

const organizationId = "org_1";
const IMPORT = "Importar planilha";
const LOAD_FAILED = /Não foi possível abrir a importação/;

function product(
  n: number,
  name: string,
  status: ProductReadModel["status"] = "active"
): ProductReadModel {
  return {
    archivedAt: status === "archived" ? "2026-10-14T12:00:00.000Z" : null,
    categoryId: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    deletedAt: null,
    description: null,
    id: `0199c2d0-0000-7000-8000-00000000004${n}`,
    name,
    organizationId,
    status,
    updatedAt: "2026-10-14T12:00:00.000Z",
    variants: [{ listPrice: null, sku: null, values: [] }],
    version: 1,
  };
}

const jacket = product(1, "Jaqueta");
const archivedCap = product(3, "Boné", "archived");

type User = ReturnType<typeof userEvent.setup>;

const ORGANIZATION = {
  id: organizationId,
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

async function renderPage(
  address = "/products",
  screenOf = (
    <TabPanelScope>
      <ProductsPage />
    </TabPanelScope>
  )
) {
  window.history.replaceState(null, "", address);
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      {screenOf}
    </StaticOrganizationProvider>
  );
  await screen.findByRole("button", { name: "Mais ações para Jaqueta" });
  return userEvent.setup();
}

// `hidden`: an open dialog takes the page out of the accessibility tree
const importButton = () =>
  screen.getByRole("button", { hidden: true, name: IMPORT });
const busy = () => importButton().getAttribute("aria-busy");
const dialog = () => screen.queryByRole("dialog");
const importDialog = () => screen.queryByRole("dialog", { name: IMPORT });
const focused = () => document.activeElement as HTMLInputElement;

/** Lets the effects and the timers of the dialog and of the focus run. */
const settle = () =>
  act(() => new Promise<void>((done) => setTimeout(done, 50)));

async function answer(download: "arrive" | "fail") {
  await act(async () => {
    chunk[download]();
    await chunk.waiting.catch(() => undefined);
  });
  await settle();
}

async function rowAction(user: User, of: ProductReadModel, item: string) {
  await user.click(
    screen.getByRole("button", { name: `Mais ações para ${of.name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

async function openNew(user: User) {
  await user.click(screen.getByRole("button", { name: "Novo produto" }));
  await screen.findByRole("dialog");
  await user.click(
    within(screen.getByRole("dialog")).getByRole("textbox", {
      name: "Nome do produto",
    })
  );
}

/** Each other window of the page, left with the focus where the person is in it. */
const WINDOWS: [string, (user: User) => Promise<void>][] = [
  ["criar", openNew],
  [
    "editar",
    async (user) => {
      await user.click(
        screen.getByRole("button", { name: `Editar ${jacket.name}` })
      );
      await screen.findByRole("dialog");
    },
  ],
  [
    "variantes",
    async (user) => {
      await rowAction(user, jacket, "Variantes");
      await screen.findByRole("dialog");
    },
  ],
  [
    "imagens",
    async (user) => {
      await rowAction(user, jacket, "Imagens");
      await screen.findByRole("dialog");
    },
  ],
  [
    "a confirmação de excluir",
    async (user) => {
      await user.click(screen.getByRole("tab", { name: "Arquivados" }));
      await screen.findByRole("button", { name: "Mais ações para Boné" });
      await rowAction(user, archivedCap, "Excluir…");
      await screen.findByRole("dialog");
      await user.click(
        screen.getByLabelText("Digite o nome do produto para confirmar")
      );
    },
  ],
];

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

// the first import of the dialog runs its whole module graph: before the tests, so their waits measure the screen
beforeAll(async () => {
  await import("./product-import/product-import-dialog");
}, 60_000);

beforeEach(() => {
  chunk.loads = 0;
  chunk.waiting = new Promise<void>((resolve, reject) => {
    chunk.arrive = resolve;
    chunk.fail = () => reject(new TypeError("chunk did not load"));
  });
  api.list.mockReset();
  api.list.mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({
      products: status === "archived" ? [archivedCap] : [jacket],
    })
  );
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/products");
});

describe("Produtos: outra janela desiste da importação que ainda baixa", {
  timeout: 30_000,
}, () => {
  it.each(WINDOWS)(
    "%s: nada abre por cima quando o código chega, e o foco não se move",
    async (name, open) => {
      const user = await renderPage();
      await user.click(importButton());
      expect(busy()).toBe("true");

      await open(user);
      await settle();
      const kept = focused();
      expect(screen.getByRole("dialog").contains(kept)).toBe(true);
      // the delete question is on "Arquivados", where the title has no buttons
      const title = screen.queryByRole("button", {
        hidden: true,
        name: IMPORT,
      });
      expect(title === null).toBe(name === "a confirmação de excluir");
      expect(title?.getAttribute("aria-busy") ?? null).toBeNull();

      await answer("arrive");

      expect(importDialog()).toBeNull();
      expect(screen.getAllByRole("dialog")).toHaveLength(1);
      expect(focused()).toBe(kept);
    }
  );

  it("“Dar entrada por planilha” (o endereço) também desiste", async () => {
    const user = await renderPage("/products?importar=entrada");
    expect(busy()).toBe("true");

    await openNew(user);
    await settle();
    expect(busy()).toBeNull();
    await user.keyboard("Me");
    await answer("arrive");
    await user.keyboard("ia");

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(focused().value).toBe("Meia");
  });

  it.each(["depois de o código chegar", "com o código ainda vindo"])(
    "o toque seguinte, %s, abre sem um segundo pedido",
    async (when) => {
      const user = await renderPage();
      await user.click(importButton());
      await openNew(user);
      await user.keyboard("{Escape}");
      await waitFor(() => expect(dialog()).toBeNull());

      if (when === "depois de o código chegar") {
        await answer("arrive");
        expect(dialog()).toBeNull();
        await user.click(importButton());
      } else {
        await user.click(importButton());
        await answer("arrive");
      }

      expect(await screen.findByRole("dialog", { name: IMPORT })).toBeTruthy();
      expect(chunk.loads).toBe(1);
    }
  );

  it("a falha depois da desistência não avisa nem move o foco", async () => {
    const user = await renderPage();
    await user.click(importButton());
    await openNew(user);
    await settle();
    const kept = focused();

    await answer("fail");

    expect(screen.queryByText(LOAD_FAILED)).toBeNull();
    expect(focused()).toBe(kept);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(dialog()).toBeNull());
    expect(screen.queryByText(LOAD_FAILED)).toBeNull();
    expect(busy()).toBeNull();
  });

  it("um toque novo antes da falha é um pedido novo: a falha avisa", async () => {
    const user = await renderPage();
    await user.click(importButton());
    await openNew(user);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(dialog()).toBeNull());
    await user.click(importButton());

    await answer("fail");

    expect(screen.getByText(LOAD_FAILED)).toBeTruthy();
    expect(chunk.loads).toBe(1);
  });
});

/** A new product's form left typed keeps the tab Produtos drawn, hidden, when the person goes to Categorias. */
async function goToCategoriesWithKeptDraft() {
  const user = await renderPage("/products", <CatalogProductsScreen />);
  await openNew(user);
  await user.keyboard("Meia");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(dialog()).toBeNull());
  return user;
}

describe("Produtos: a aba que segue montada em Categorias", {
  timeout: 30_000,
}, () => {
  it("ir a Categorias com o código baixando desiste: nada abre por cima de “Nova categoria”", async () => {
    const user = await goToCategoriesWithKeptDraft();
    await user.click(importButton());
    expect(busy()).toBe("true");

    await user.click(screen.getByRole("tab", { name: "Categorias" }));
    await user.click(
      await screen.findByRole("button", { name: "Nova categoria" })
    );
    await screen.findByRole("dialog");
    await settle();
    const kept = focused();
    await answer("arrive");

    expect(importDialog()).toBeNull();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(focused()).toBe(kept);
  });

  it("o toque de Categorias em “Importar planilha” abre a importação como antes", async () => {
    const user = await goToCategoriesWithKeptDraft();
    await user.click(screen.getByRole("tab", { name: "Categorias" }));
    await screen.findByRole("button", { name: "Nova categoria" });

    await user.click(importButton());
    await answer("arrive");

    expect(await screen.findByRole("dialog", { name: IMPORT })).toBeTruthy();
  });
});
