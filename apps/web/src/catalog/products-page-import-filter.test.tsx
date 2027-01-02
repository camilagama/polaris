// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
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
const api = vi.hoisted(() => ({
  archive: vi.fn(),
  list: vi.fn(),
  readPlan: vi.fn(),
}));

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
    billing: { readPlan: api.readPlan },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: { archive: api.archive, list: api.list },
  },
}));
vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));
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
import { planRead } from "../lib/plan-read";
import { CatalogProductsScreen } from "./catalog-products-screen";
import { ProductsPage } from "./products-page";

const organizationId = "org_1";
const IMPORT = "Importar planilha";
const LOAD_FAILED = /Não foi possível abrir a importação/;
const LOAD_MORE = /^Carregar mais/;
const ARCHIVED_NOTICE = /“Produto 01” arquivado/;

function product(
  n: number,
  status: ProductReadModel["status"] = "active"
): ProductReadModel {
  const suffix = String(n).padStart(2, "0");
  return {
    archivedAt: status === "archived" ? "2026-10-14T12:00:00.000Z" : null,
    categoryId: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    deletedAt: null,
    description: null,
    id: `0199c2d0-0000-7000-8000-0000000000${suffix}`,
    name: `Produto ${suffix}`,
    organizationId,
    status,
    updatedAt: "2026-10-14T12:00:00.000Z",
    variants: [{ listPrice: null, sku: null, values: [] }],
    version: 1,
  };
}

// one more than a page of the list, for "Carregar mais"
const active = Array.from({ length: 51 }, (_, index) => product(index + 1));
const archived = product(60, "archived");

const nearLimit = {
  limits: { goals: 1, images: 50, variants: 60 },
  state: "free",
  usage: { freeable: { products: 2 }, goals: 0, images: 0, variants: 57 },
};

const ORGANIZATION = {
  id: organizationId,
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

/** The page alone has its own title buttons; inside the tabs the buttons are above them and hear of the list. */
const SCREENS = [
  [
    "só a tela",
    <TabPanelScope key="alone">
      <ProductsPage />
    </TabPanelScope>,
  ],
  ["com as abas do catálogo", <CatalogProductsScreen key="tabs" />],
] as const;

async function renderPage(
  screenOf: (typeof SCREENS)[number][1] = SCREENS[0][1]
) {
  window.history.replaceState(null, "", "/products");
  render(
    <StaticOrganizationProvider billingSelfService organization={ORGANIZATION}>
      {screenOf}
    </StaticOrganizationProvider>
  );
  await screen.findByRole("button", { name: "Editar Produto 01" });
  return userEvent.setup();
}

// `hidden`: an open dialog takes the page out of the accessibility tree
const importButton = () =>
  screen.getByRole("button", { hidden: true, name: IMPORT });
const busy = () => importButton().getAttribute("aria-busy");
const importDialog = () => screen.queryByRole("dialog", { name: IMPORT });
const tab = (name: string) => screen.getByRole("tab", { hidden: true, name });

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

type User = ReturnType<typeof userEvent.setup>;

/** The two ways the person changes the list to "Arquivados". */
const WAYS: [string, (user: User) => Promise<void>][] = [
  ["a aba Arquivados", (user) => user.click(tab("Arquivados"))],
  [
    "“Ver arquivados” do aviso de limite",
    async (user) => {
      await user.click(
        await screen.findByRole("link", { name: "Ver arquivados" })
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
  planRead.clear();
  api.readPlan.mockReset().mockResolvedValue(nearLimit);
  api.list.mockReset().mockImplementation(({ status }: { status: string }) =>
    Promise.resolve({
      products: status === "archived" ? [archived] : active,
    })
  );
  api.archive.mockReset().mockResolvedValue({
    changed: true,
    product: { ...product(1, "archived"), version: 2 },
  });
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/products");
});

describe("Produtos: ir aos arquivados desiste da importação que ainda baixa", {
  timeout: 30_000,
}, () => {
  describe.each(SCREENS)("%s", (_screen, screenOf) => {
    it.each(WAYS)(
      "%s: nada abre sobre os arquivados, e o foco não se move",
      async (_way, goToArchived) => {
        const user = await renderPage(screenOf);
        await user.click(importButton());
        expect(busy()).toBe("true");

        await goToArchived(user);
        await screen.findByRole("button", {
          name: "Mais ações para Produto 60",
        });
        await settle();
        const kept = document.activeElement;
        expect(kept).toBe(tab("Arquivados"));

        await answer("arrive");

        expect(screen.queryByRole("dialog")).toBeNull();
        expect(document.activeElement).toBe(kept);
      }
    );
  });

  it.each(SCREENS)(
    "%s: de volta aos ativos o botão já está normal, e o toque abre sem um segundo pedido",
    async (_screen, screenOf) => {
      const user = await renderPage(screenOf);
      await user.click(importButton());
      await user.click(tab("Arquivados"));
      await user.click(tab("Ativos"));
      await screen.findByRole("button", { name: "Editar Produto 01" });
      expect(busy()).toBeNull();

      await user.click(importButton());
      await answer("arrive");

      expect(await screen.findByRole("dialog", { name: IMPORT })).toBeTruthy();
      expect(chunk.loads).toBe(1);
    }
  );

  it("a falha depois da desistência não avisa nem move o foco", async () => {
    const user = await renderPage();
    await user.click(importButton());
    await user.click(tab("Arquivados"));
    await settle();
    const kept = document.activeElement;

    await answer("fail");

    expect(screen.queryByText(LOAD_FAILED)).toBeNull();
    expect(document.activeElement).toBe(kept);
  });
});

describe("Produtos: arquivar pela linha desiste da importação que ainda baixa", {
  timeout: 30_000,
}, () => {
  it("arquivar pela linha desiste: nada abre quando o código chega", async () => {
    const user = await renderPage();
    await user.click(importButton());
    expect(busy()).toBe("true");

    const reads = api.list.mock.calls.length;
    await user.click(
      screen.getByRole("button", { name: "Mais ações para Produto 01" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
    await screen.findByText(ARCHIVED_NOTICE);
    expect(api.list.mock.calls.length).toBeGreaterThan(reads);
    expect(busy()).toBeNull();
    await answer("arrive");

    expect(importDialog()).toBeNull();
  });
});

describe("Produtos: o que não desiste da importação", {
  timeout: 30_000,
}, () => {
  it.each<[string, (user: User) => Promise<void>]>([
    [
      "buscar por texto",
      async (user) => {
        await user.type(screen.getByRole("searchbox"), "Produto");
      },
    ],
    [
      "carregar mais",
      async (user) => {
        await user.click(screen.getByRole("button", { name: LOAD_MORE }));
        await screen.findByRole("button", { name: "Editar Produto 51" });
      },
    ],
  ])("%s: ela abre quando o código chega", async (_name, act_) => {
    const user = await renderPage();
    await user.click(importButton());

    await act_(user);
    expect(busy()).toBe("true");
    await answer("arrive");

    expect(await screen.findByRole("dialog", { name: IMPORT })).toBeTruthy();
  });

  it("a importação já aberta não fecha se a lista vai aos arquivados", async () => {
    const user = await renderPage();
    await user.click(importButton());
    await answer("arrive");
    await screen.findByRole("dialog", { name: IMPORT });

    // the modal keeps the person off the tab: the event goes straight to it
    fireEvent.click(tab("Arquivados"));
    await settle();

    expect(tab("Arquivados").getAttribute("aria-selected")).toBe("true");
    expect(importDialog()).toBeTruthy();
  });
});
