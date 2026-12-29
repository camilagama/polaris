// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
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
        refresh: () => undefined,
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
      useHoldSwap(dirty, "Salvar preço");
      return (
        <button onClick={type} type="button">
          Digitar preço
        </button>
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
      const send = useCallback(() => setDirty(false), []);
      useHoldSwap(dirty, "Enviar imagem");
      return (
        <>
          <button onClick={pick} type="button">
            Escolher imagem
          </button>
          <button onClick={send} type="button">
            Enviar a imagem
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
import { hasUnsentWork } from "../lib/unsent-work";
import { ProductsPage } from "./products-page";

const LEFT = "“Jaqueta” mudou em outro aparelho e saiu desta lista.";
const LEFT_UNSAVED = `${LEFT} Suas alterações não foram salvas.`;
const NAME_FIELD = /Nome do produto/;
const MISSING_TAB = /Falta tocar/;
const UNSENT_SENTENCE = /alterações não foram salvas/;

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

function leaveList() {
  act(() => listing.setProducts([]));
}

async function expectNotice(text: string) {
  await screen.findByText(text);
  expect(screen.queryByRole("dialog")).toBeNull();
}

describe("o produto sai da lista com algo sem enviar numa aba", () => {
  it("só a aba Imagens com algo sem enviar: diz que as alterações não foram salvas", async () => {
    const user = await openTab("Imagens");
    await user.click(screen.getByRole("button", { name: "Escolher imagem" }));

    leaveList();

    await expectNotice(LEFT_UNSAVED);
  });

  it("salvar os dados com variantes sem enviar mantém o diálogo; depois, o aviso diz que não foi salvo", async () => {
    const user = await openTab("Variantes");
    await user.click(screen.getByRole("button", { name: "Digitar preço" }));
    await user.click(screen.getByRole("tab", { name: "Dados" }));
    const name = screen.getByRole("textbox", { name: NAME_FIELD });
    await user.clear(name);
    await user.type(name, "Casaco");
    update.mockResolvedValue({
      changed: true,
      product: { ...jacket, name: "Casaco", version: 2 },
    });

    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await screen.findByText(MISSING_TAB);
    expect(screen.getByRole("dialog")).toBeTruthy();
    act(() => listing.setProducts([{ ...jacket, name: "Casaco", version: 2 }]));
    leaveList();
    await expectNotice(LEFT_UNSAVED.replace("Jaqueta", "Casaco"));
  });

  it("nada digitado em nenhuma aba: o aviso fica sem a frase", async () => {
    await openTab("Imagens");

    leaveList();

    await expectNotice(LEFT);
  });

  it("algo digitado e depois desfeito ou enviado: o aviso fica sem a frase", async () => {
    const user = await openTab("Imagens");
    await user.click(screen.getByRole("button", { name: "Escolher imagem" }));
    await user.click(screen.getByRole("button", { name: "Enviar a imagem" }));

    leaveList();

    await expectNotice(LEFT);
  });

  it("nada digitado em nenhuma aba, fechar com Esc e depois o produto sair da lista: nenhum aviso fala de alteração por enviar", async () => {
    const user = await openTab("Imagens");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    leaveList();

    await waitFor(() => expect(screen.queryByText("Jaqueta")).toBeNull());
    expect(screen.queryByText(LEFT)).toBeNull();
    expect(screen.queryByText(UNSENT_SENTENCE)).toBeNull();
    expect(hasUnsentWork()).toBe(false);
  });
});
