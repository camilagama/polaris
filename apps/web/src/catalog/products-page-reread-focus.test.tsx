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
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const archive = vi.fn();
const productList = vi.fn();
const setVariantSku = vi.fn();
const device = vi.hoisted(() => ({ useCopy: (): unknown => null }));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => device.useCopy(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: {
      archive: (input: unknown) => archive(input),
      getVariants: ({ id }: { id: string }) =>
        Promise.resolve(configurationOf(id)),
      list: () => productList(),
      setVariantSku: (input: unknown) => setVariantSku(input),
    },
  },
}));

vi.mock("./product-media-panel", () => ({
  ProductMediaPanel: () => <p>Imagens do produto</p>,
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
import { StaticOrganizationProvider } from "../lib/current-organization";
import { toLocalProductRow } from "./local-products";
import { ProductsPage } from "./products-page";

const organizationId = "org_1";
const SKU_FIELD = /^SKU/;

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
  variants: [{ listPrice: null, sku: null, values: [] }],
  version: 1,
});
const jacket = product(1, "Jaqueta");
const shirt = product(2, "Camisa");

const configurationOf = (productId: string) => ({
  configured: false,
  options: [],
  productId,
  productVersion: 1,
  variants: [
    {
      id: `${productId}-v`,
      isDefault: true,
      listPrice: null,
      position: null,
      sku: null,
      values: [],
      version: 1,
    },
  ],
});

const archivedJacket: ProductReadModel = {
  ...jacket,
  archivedAt: "2026-10-15T12:00:00.000Z",
  status: "archived",
  version: 2,
};

const title = () => screen.getByRole("heading", { name: "Produtos" });
const search = () => screen.getByRole("searchbox", { name: "Buscar produto" });
const tab = (name: string) => screen.getByRole("tab", { name });
const menuOf = (name: string) =>
  screen.queryByRole<HTMLButtonElement>("button", {
    name: `Mais ações para ${name}`,
  });

/** The next read of the list stays open: the skeleton is on screen until the test answers it. */
function holdNextRead() {
  let succeed: () => void = () => undefined;
  let fail: () => void = () => undefined;
  productList.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        succeed = () => resolve({ products: [jacket, shirt] });
        fail = () =>
          reject(Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" }));
      })
  );
  return {
    fail: async () => {
      await act(async () => fail());
      await screen.findByRole("button", { name: "Tentar novamente" });
    },
    succeed: async () => {
      await act(async () => succeed());
      await screen.findByRole("button", { name: "Mais ações para Camisa" });
    },
  };
}

async function renderPage() {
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
  await screen.findByRole("button", { name: "Mais ações para Jaqueta" });
  return userEvent.setup();
}

type User = Awaited<ReturnType<typeof renderPage>>;

async function chooseInMenu(user: User, name: string, item: string) {
  await user.click(menuOf(name) as HTMLButtonElement);
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

/**
 * "Salvar SKU" with the dialog closed before the answer: the focus is back on the row's menu, and the returned
 * function brings the answer, which reads the list again.
 */
async function leaveSkuSaveOnTheWay(user: User, name: string) {
  const of = name === "Jaqueta" ? jacket : shirt;
  let answer: () => void = () => undefined;
  setVariantSku.mockReturnValue(
    new Promise((resolve) => {
      answer = () =>
        resolve({
          changed: true,
          configuration: { ...configurationOf(of.id), productVersion: 2 },
          product: { ...of, version: 2 },
        });
    })
  );
  await chooseInMenu(user, name, "Variantes");
  await user.type(
    await screen.findByRole("textbox", { name: SKU_FIELD }),
    "SKU-1"
  );
  await user.click(screen.getByRole("button", { name: "Salvar SKU" }));
  const footer = document.querySelector<HTMLElement>(
    '[data-slot="dialog-footer"]'
  );
  await user.click(
    within(footer as HTMLElement).getByRole("button", { name: "Fechar" })
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(menuOf(name)));
  return () => act(async () => answer());
}

/** A click on the blank page: nothing holds the focus. */
function leaveEveryControl() {
  act(() => (document.activeElement as HTMLElement | null)?.blur());
  expect(document.activeElement).toBe(document.body);
}

async function failTheReadOfArchivedAwayFromTheList(user: User) {
  const later = holdNextRead();
  await user.click(tab("Arquivados"));
  leaveEveryControl();
  await later.fail();
}

/**
 * The copy of the device: the rows are read again when the runtime says they changed, and no skeleton is drawn then.
 */
function deviceCopy() {
  let rows = [jacket, shirt].map(toLocalProductRow);
  const readRows = vi.fn((name: string) =>
    Promise.resolve(name === "products" ? rows : [])
  );
  const listeners = new Set<() => void>();
  const stores = {
    outbox: { snapshot: () => Promise.resolve({ commands: [] }) },
    writer: {
      rows: readRows,
      upsert: () => {
        rows = [archivedJacket, shirt].map(toLocalProductRow);
        return Promise.resolve();
      },
    },
  };
  const runtime = {
    localDataChanged: () => {
      workspace = { ...workspace };
      for (const listener of listeners) {
        listener();
      }
    },
    refreshCounts: () => Promise.resolve(),
    syncNow: () => Promise.resolve(),
  };
  let workspace = { online: true, runtime, stores };
  return {
    holdReadsUntilFailed: () => {
      let fail: () => void = () => undefined;
      const failed = new Promise<never>((_, reject) => {
        fail = () => reject(new Error("falha"));
      });
      readRows.mockReturnValue(failed);
      return () => act(async () => fail());
    },
    current: () => workspace,
    otherDeviceArchives: (id: string) => {
      rows = rows.filter((row) => row.id !== id);
      runtime.localDataChanged();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  window.history.replaceState(null, "", "/products");
  device.useCopy = () => null;
  productList.mockResolvedValue({ products: [jacket, shirt] });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("Produtos: o foco quando a lista é relida", {
  timeout: 30_000,
}, () => {
  it("vai do botão da linha para o título quando o esqueleto entra, e fica lá", async () => {
    const user = await renderPage();
    const answerSave = await leaveSkuSaveOnTheWay(user, "Jaqueta");
    const read = holdNextRead();

    await answerSave();

    expect(menuOf("Jaqueta")).toBeNull();
    expect(document.activeElement).toBe(title());
    await read.succeed();
    expect(document.activeElement).toBe(title());
  });

  it.each([
    ["na busca", search],
    ["no filtro", () => tab("Ativos")],
  ])("não se move se a pessoa está %s", async (_where, target) => {
    const user = await renderPage();
    const answerSave = await leaveSkuSaveOnTheWay(user, "Jaqueta");
    act(() => target().focus());
    const read = holdNextRead();

    await answerSave();
    expect(menuOf("Jaqueta")).toBeNull();
    expect(document.activeElement).toBe(target());
    await read.succeed();

    expect(document.activeElement).toBe(target());
  });

  it("não leva o foco, numa falha posterior, de quem não voltou à lista", async () => {
    const user = await renderPage();
    const answerSave = await leaveSkuSaveOnTheWay(user, "Jaqueta");
    const read = holdNextRead();
    await answerSave();
    await read.succeed();
    leaveEveryControl();

    await failTheReadOfArchivedAwayFromTheList(user);

    expect(document.activeElement).toBe(document.body);
  });
});

describe("Produtos: o foco e a ação na linha", { timeout: 30_000 }, () => {
  it("a releitura durante a ação não passa pelo título: o foco fica com o aviso", async () => {
    const user = await renderPage();
    const answerSave = await leaveSkuSaveOnTheWay(user, "Camisa");
    let answerArchive: () => void = () => undefined;
    archive.mockReturnValue(
      new Promise((resolve) => {
        answerArchive = () =>
          resolve({ changed: true, product: archivedJacket });
      })
    );
    await chooseInMenu(user, "Jaqueta", "Arquivar");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    act(() => menuOf("Camisa")?.focus());
    expect(document.activeElement).toBe(menuOf("Camisa"));
    const focusTitle = vi.spyOn(title(), "focus");
    const read = holdNextRead();

    await answerSave();
    expect(menuOf("Camisa")).toBeNull();
    expect(focusTitle).not.toHaveBeenCalled();
    await read.succeed();
    await act(async () => answerArchive());

    const notice = await screen.findByText("Produto “Jaqueta” arquivado.");
    await waitFor(() =>
      expect(document.activeElement?.contains(notice)).toBe(true)
    );
    expect(focusTitle).not.toHaveBeenCalled();
  });

  it("com a cópia do aparelho, a linha que sai durante a ação não deixa a marca para uma falha posterior", async () => {
    const copy = deviceCopy();
    device.useCopy = () => useSyncExternalStore(copy.subscribe, copy.current);
    const user = await renderPage();
    let answerArchive: () => void = () => undefined;
    archive.mockReturnValue(
      new Promise((resolve) => {
        answerArchive = () =>
          resolve({ changed: true, product: archivedJacket });
      })
    );
    await chooseInMenu(user, "Jaqueta", "Arquivar");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    act(() => menuOf("Camisa")?.focus());
    expect(document.activeElement).toBe(menuOf("Camisa"));
    await act(async () => copy.otherDeviceArchives(shirt.id));
    await waitFor(() => expect(menuOf("Camisa")).toBeNull());
    await act(async () => answerArchive());
    const notice = await screen.findByText("Produto “Jaqueta” arquivado.");
    await waitFor(() =>
      expect(document.activeElement?.contains(notice)).toBe(true)
    );
    await waitFor(() => expect(menuOf("Jaqueta")).toBeNull());
    leaveEveryControl();

    const failReads = copy.holdReadsUntilFailed();
    await user.click(tab("Arquivados"));
    leaveEveryControl();
    await failReads();
    await screen.findByRole("button", { name: "Tentar novamente" });

    expect(document.activeElement).toBe(document.body);
  });
});
