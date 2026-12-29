// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const organizationId = "org_1";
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

const listing = vi.hoisted(() => ({
  initial: [] as unknown[],
  link: null as null | {
    onProduct: (product: unknown, variantId: string | null) => void;
  },
  setProducts: (_next: ProductReadModel[]): void => undefined,
}));

const update = vi.fn();
const refresh = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    product: { update: (input: unknown) => update(input) },
  },
}));

vi.mock("./use-products-link", () => ({
  useProductsLink: (
    _workspace: unknown,
    _organizationId: string,
    handlers: NonNullable<typeof listing.link>
  ) => {
    listing.link = handlers;
    return { retry: () => undefined };
  },
}));

vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => ({
    dataVersion: 0,
    online: true,
    runtime: { syncNow: () => Promise.resolve() },
    stores: {
      writer: {
        rows: () => Promise.resolve([]),
        upsert: () => Promise.resolve(),
      },
    },
  }),
}));

vi.mock("./use-products-data", async () => {
  const { useState } = await import("react");
  return {
    useProductsData: () => {
      const [products, setProducts] = useState<ProductReadModel[]>(
        listing.initial as ProductReadModel[]
      );
      listing.setProducts = setProducts;
      return {
        categories: [],
        isLoading: false,
        loadError: null,
        products,
        refresh: () => refresh(),
        syncStates: new Map(),
      };
    },
  };
});

vi.mock("./product-variants-panel", async () => {
  const { useCallback, useState } = await import("react");
  const { useHoldSwap } = await import("../lib/unsent-work");
  return {
    ProductVariantsPanel: () => {
      const [dirty, setDirty] = useState(false);
      const type = useCallback(() => setDirty(true), []);
      const undo = useCallback(() => setDirty(false), []);
      useHoldSwap(dirty, "Salvar preço");
      return (
        <>
          <button onClick={type} type="button">
            Digitar preço
          </button>
          <button onClick={undo} type="button">
            Desfazer o preço
          </button>
        </>
      );
    },
  };
});

vi.mock("./product-media-panel", async () => {
  const { useCallback, useState } = await import("react");
  const { useHoldSwap } = await import("../lib/unsent-work");
  return {
    ProductMediaPanel: () => {
      const [dirty, setDirty] = useState(false);
      const pick = useCallback(() => setDirty(true), []);
      const undo = useCallback(() => setDirty(false), []);
      useHoldSwap(dirty, "Enviar imagem");
      return (
        <>
          <button onClick={pick} type="button">
            Escolher imagem
          </button>
          <button onClick={undo} type="button">
            Desfazer a imagem
          </button>
        </>
      );
    },
  };
});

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
import { ProductsPage } from "./products-page";

const LEFT = "“Jaqueta” mudou em outro aparelho e saiu desta lista.";
const LEFT_UNSAVED = `${LEFT} Suas alterações não foram salvas.`;

beforeEach(() => {
  listing.initial = [jacket];
  listing.link = null;
  listing.setProducts = () => undefined;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderPage() {
  return render(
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
}

async function openTab(tab: "Imagens" | "Variantes") {
  const user = userEvent.setup();
  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
  );
  await user.click(await screen.findByRole("menuitem", { name: tab }));
  await screen.findByRole("dialog");
  return user;
}

/** The product leaves the list while the closing dialog still holds its form: the save is sent from there. */
function saveAfterLeavingTheList() {
  act(() => listing.setProducts([]));
  const form = screen.getByRole("dialog").querySelector("form");
  expect(form).not.toBeNull();
  act(() => {
    fireEvent.submit(form as HTMLFormElement);
  });
}

function sentAlert() {
  return screen.getAllByRole("alert");
}

async function expectSaveRefused(text: string) {
  await vi.waitFor(() =>
    expect(sentAlert().some((alert) => alert.textContent === text)).toBe(true)
  );
  expect(update).not.toHaveBeenCalled();
  expect(refresh).toHaveBeenCalled();
}

describe("salvar um produto que já saiu da lista", () => {
  it.each([
    ["Variantes", "Digitar preço"],
    ["Imagens", "Escolher imagem"],
  ] as const)(
    "com algo sem enviar na aba %s: diz que não foi salvo, não chama product.update e relê a lista",
    async (tab, typing) => {
      const user = await openTab(tab);
      await user.click(screen.getByRole("button", { name: typing }));
      refresh.mockClear();

      saveAfterLeavingTheList();

      await expectSaveRefused(LEFT_UNSAVED);
    }
  );

  it("sem nada pendente em nenhuma aba: o aviso sai sem a frase, e ainda relê a lista sem chamar product.update", async () => {
    await openTab("Imagens");
    refresh.mockClear();

    saveAfterLeavingTheList();

    await expectSaveRefused(LEFT);
  });

  it.each([
    ["Variantes", "Digitar preço", "Desfazer o preço"],
    ["Imagens", "Escolher imagem", "Desfazer a imagem"],
  ] as const)(
    "algo digitado na aba %s e desfeito à mão: o aviso sai sem a frase",
    async (tab, typing, undoing) => {
      const user = await openTab(tab);
      await user.click(screen.getByRole("button", { name: typing }));
      await user.click(screen.getByRole("button", { name: undoing }));
      refresh.mockClear();

      saveAfterLeavingTheList();

      await expectSaveRefused(LEFT);
    }
  );
});
