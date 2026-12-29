// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, render, screen } from "@testing-library/react";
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
  const { useCallback } = await import("react");
  return {
    ProductVariantsPanel: (props: {
      onConfigurationDraftChange: (id: string, next: unknown) => void;
      product: ProductReadModel;
    }) => {
      const { onConfigurationDraftChange, product } = props;
      const type = useCallback(
        () =>
          onConfigurationDraftChange(product.id, {
            selectedOptions: [],
            valueLines: {},
            variants: [],
          }),
        [onConfigurationDraftChange, product.id]
      );
      return (
        <button onClick={type} type="button">
          Digitar variante
        </button>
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
const ANY_LEFT = "mudou em outro aparelho";
const NAME_FIELD = /Nome do produto/;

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

async function openEditing() {
  const user = userEvent.setup();
  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Editar Jaqueta" })
  );
  await screen.findByRole("dialog");
  return user;
}

async function openVariants() {
  const user = userEvent.setup();
  renderPage();
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Variantes" }));
  await screen.findByRole("dialog");
  return user;
}

function leaveList() {
  act(() => listing.setProducts([]));
}

async function expectNoticeWithFocus(text: string) {
  const notice = await screen.findByText(text);
  expect(screen.queryByRole("dialog")).toBeNull();
  await vi.waitFor(() =>
    expect(notice.closest('[tabindex="-1"]')).toBe(document.activeElement)
  );
}

describe("o produto do diálogo aberto sai da lista relida", () => {
  it("sem nada digitado: diz que mudou em outro aparelho, com o foco no aviso", async () => {
    await openEditing();

    leaveList();

    await expectNoticeWithFocus(LEFT);
  });

  it("com dados digitados: diz também que as alterações não foram salvas, com o nome da lista", async () => {
    const user = await openEditing();
    const name = screen.getByRole("textbox", { name: NAME_FIELD });
    await user.clear(name);
    await user.type(name, "Casaco");

    leaveList();

    await expectNoticeWithFocus(LEFT_UNSAVED);
    expect(screen.queryByText("Casaco", { exact: false })).toBeNull();
  });

  it("com variantes digitadas: diz também que as alterações não foram salvas", async () => {
    const user = await openVariants();
    await user.click(screen.getByRole("button", { name: "Digitar variante" }));

    leaveList();

    await expectNoticeWithFocus(LEFT_UNSAVED);
  });
});

describe("as outras formas de fechar não dizem que o produto saiu da lista", () => {
  it("Esc", async () => {
    const user = await openEditing();

    await user.keyboard("{Escape}");

    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(ANY_LEFT, { exact: false })).toBeNull();
  });

  it("Fechar (×)", async () => {
    const user = await openEditing();

    await user.click(screen.getByRole("button", { name: "Fechar" }));

    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(ANY_LEFT, { exact: false })).toBeNull();
  });

  it("Cancelar", async () => {
    const user = await openEditing();

    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(ANY_LEFT, { exact: false })).toBeNull();
  });

  it("o produto sai da lista com o diálogo já fechado", async () => {
    const user = await openEditing();
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    leaveList();

    expect(screen.queryByText(ANY_LEFT, { exact: false })).toBeNull();
  });
});

describe("o aviso não aparece fora da saída da lista", () => {
  it("salvar fecha o diálogo e diz só o que o salvar disse", async () => {
    const user = await openEditing();
    const name = screen.getByRole("textbox", { name: NAME_FIELD });
    await user.clear(name);
    await user.type(name, "Casaco");
    update.mockResolvedValue({
      changed: true,
      product: { ...jacket, name: "Casaco", version: 2 },
    });

    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(
      await screen.findByText("Produto “Casaco” atualizado.")
    ).toBeTruthy();
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(ANY_LEFT, { exact: false })).toBeNull();
  });

  it("o endereço que ainda espera o produto na lista não diz que ele saiu", async () => {
    listing.initial = [];
    renderPage();
    await screen.findByRole("heading", { name: "Produtos" });

    act(() => listing.link?.onProduct(jacket, null));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(ANY_LEFT, { exact: false })).toBeNull();
    act(() => listing.setProducts([jacket]));
    await screen.findByRole("dialog");
    leaveList();
    await expectNoticeWithFocus(LEFT);
  });
});
