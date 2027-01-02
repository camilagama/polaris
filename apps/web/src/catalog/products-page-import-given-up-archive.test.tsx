// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  fireEvent,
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
  restore: vi.fn(),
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
import { ProductsPage } from "./products-page";

const organizationId = "org_1";
const IMPORT = "Importar planilha";
const LOAD_FAILED = /Não foi possível abrir a importação/;

function product(n: number, name: string): ProductReadModel {
  return {
    archivedAt: null,
    categoryId: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    deletedAt: null,
    description: null,
    id: `0199c2d0-0000-7000-8000-00000000004${n}`,
    name,
    organizationId,
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
    variants: [{ listPrice: null, sku: null, values: [] }],
    version: 1,
  };
}

const jacket = product(1, "Jaqueta");
const pants = product(2, "Calça");
const archivedJacket: ProductReadModel = {
  ...jacket,
  archivedAt: "2026-10-14T12:00:00.000Z",
  status: "archived",
  version: 2,
};

type User = ReturnType<typeof userEvent.setup>;

async function renderPage(ready = "Mais ações para Jaqueta") {
  window.history.replaceState(null, "", "/products");
  render(
    <StaticOrganizationProvider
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
  await screen.findByRole("button", { name: ready });
  return userEvent.setup();
}

// `hidden`: an open dialog takes the page out of the accessibility tree
const importButton = () =>
  screen.getByRole("button", { hidden: true, name: IMPORT });
const busy = () => importButton().getAttribute("aria-busy");
const importDialog = () => screen.queryByRole("dialog", { name: IMPORT });
const undoButton = () =>
  screen.getByRole("button", { hidden: true, name: "Desfazer" });
const focused = () => document.activeElement as HTMLElement;

/** Lets the effects and the timers of the dialog, of the menu and of the focus run. */
const settle = () =>
  act(() => new Promise<void>((done) => setTimeout(done, 50)));

async function answer(download: "arrive" | "fail") {
  await act(async () => {
    chunk[download]();
    await chunk.waiting.catch(() => undefined);
  });
  await settle();
}

async function archive(user: User) {
  await user.click(
    screen.getByRole("button", { name: "Mais ações para Jaqueta" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
}

/** As the server: the archived row leaves the list, which is what lets the focus stay on the notice. */
function archiveAnswer() {
  api.list.mockResolvedValue({ products: [pants] });
  return { changed: true, product: archivedJacket };
}

/** An archive sent and not answered yet, so that its notice arrives over a download asked after it. */
function holdArchive() {
  let release = (): void => undefined;
  api.archive.mockReturnValueOnce(
    new Promise((resolve) => {
      release = () => resolve(archiveAnswer());
    })
  );
  return () =>
    act(async () => {
      release();
      await Promise.resolve();
    });
}

/** Each action of the row or of its notice, made while the import still downloads. */
const ACTIONS: [string, (user: User) => Promise<void>, RegExp][] = [
  [
    "arquivar",
    async (user) => {
      await user.click(importButton());
      expect(busy()).toBe("true");
      await archive(user);
    },
    /Produto “Jaqueta” arquivado/,
  ],
  [
    "“Desfazer”",
    async (user) => {
      // "Importar planilha" clears the notice: "Desfazer" is beside a download only when the archive answers after it
      const release = holdArchive();
      await archive(user);
      await user.click(importButton());
      await release();
      await settle();
      expect(busy()).toBe("true");
      await user.click(undoButton());
    },
    /Produto “Jaqueta” restaurado/,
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
  api.list.mockReset().mockResolvedValue({ products: [jacket, pants] });
  api.archive.mockReset().mockImplementation(async () => archiveAnswer());
  api.restore
    .mockReset()
    .mockResolvedValue({ changed: true, product: { ...jacket, version: 3 } });
});

afterEach(cleanup);

describe("Produtos: a ação da linha desiste da importação que ainda baixa", {
  timeout: 30_000,
}, () => {
  it.each(ACTIONS)(
    "%s: nada abre por cima quando o código chega, e o foco não se move",
    async (_name, act_, said) => {
      const user = await renderPage();
      await act_(user);
      await settle();
      expect(busy()).toBeNull();
      await waitFor(() => expect(focused().textContent).toMatch(said));
      const kept = focused();

      await answer("arrive");

      expect(importDialog()).toBeNull();
      expect(focused()).toBe(kept);
    }
  );

  it.each(ACTIONS)(
    "%s: a falha do download depois não é avisada nem move o foco",
    async (_name, act_, said) => {
      const user = await renderPage();
      await act_(user);
      await settle();
      const kept = focused();

      await answer("fail");

      expect(screen.queryByText(LOAD_FAILED)).toBeNull();
      expect(screen.getByText(said)).toBeTruthy();
      expect(focused()).toBe(kept);
    }
  );

  it.each(ACTIONS)(
    "%s: o toque seguinte abre sem um segundo pedido",
    async (_name, act_) => {
      const user = await renderPage();
      await act_(user);
      await settle();
      expect(busy()).toBeNull();

      await user.click(importButton());
      expect(busy()).toBe("true");
      await answer("arrive");

      expect(await screen.findByRole("dialog", { name: IMPORT })).toBeTruthy();
      expect(chunk.loads).toBe(1);
    }
  );

  it("reler a lista por “Tentar novamente” não é desistir: ela abre quando o código chega", async () => {
    api.list.mockRejectedValueOnce(new Error("read failed"));
    const user = await renderPage("Tentar novamente");
    await user.click(importButton());

    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await screen.findByRole("button", { name: "Mais ações para Jaqueta" });
    expect(busy()).toBe("true");
    await answer("arrive");

    expect(await screen.findByRole("dialog", { name: IMPORT })).toBeTruthy();
  });

  it("a importação já aberta não fecha com a resposta do arquivamento nem com o “Desfazer”", async () => {
    const release = holdArchive();
    const user = await renderPage();
    await archive(user);
    await user.click(importButton());
    await answer("arrive");
    await screen.findByRole("dialog", { name: IMPORT });

    await release();
    await settle();
    expect(importDialog()).toBeTruthy();

    // under a modal dialog no pointer reaches it: the event goes straight to the button
    fireEvent.click(undoButton());
    await settle();

    expect(api.restore).toHaveBeenCalledTimes(1);
    expect(importDialog()).toBeTruthy();
  });
});
