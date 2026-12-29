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

const shirt: ProductReadModel = {
  ...jacket,
  id: "0199c2d0-0000-7000-8000-000000000022",
  name: "Camisa",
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
import { hasUnsentWork } from "../lib/unsent-work";
import { ProductsPage } from "./products-page";

const NAME_FIELD = /Nome do produto/;

beforeEach(() => {
  listing.initial = [jacket, shirt];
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

async function openEditing(name = "Jaqueta") {
  const user = userEvent.setup();
  renderPage();
  await user.click(
    await screen.findByRole("button", { name: `Editar ${name}` })
  );
  await screen.findByRole("dialog");
  return user;
}

async function typeName(
  user: ReturnType<typeof userEvent.setup>,
  text: string
) {
  const field = screen.getByRole("textbox", { name: NAME_FIELD });
  await user.clear(field);
  await user.type(field, text);
}

async function jacketLeaves() {
  act(() => listing.setProducts([shirt]));
  await screen.findByText("mudou em outro aparelho", { exact: false });
  expect(screen.queryByRole("dialog")).toBeNull();
}

describe("o produto aberto sai da lista e a página diz se há trabalho por enviar", () => {
  it("sem nada digitado: não segura a versão nova", async () => {
    await openEditing();
    expect(hasUnsentWork()).toBe(false);

    await jacketLeaves();

    expect(hasUnsentWork()).toBe(false);
  });

  it("com o nome alterado e não enviado: continua contando", async () => {
    const user = await openEditing();
    await typeName(user, "Casaco");

    await jacketLeaves();

    expect(hasUnsentWork()).toBe(true);
  });

  it("com variação alterada e não enviada: continua contando", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Variantes" })
    );
    await screen.findByRole("dialog");
    await user.click(screen.getByRole("button", { name: "Digitar variante" }));

    await jacketLeaves();

    expect(hasUnsentWork()).toBe(true);
  });

  it("produto novo com o formulário preenchido: continua contando", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Novo produto" })
    );
    await screen.findByRole("dialog");
    expect(hasUnsentWork()).toBe(false);

    await typeName(user, "Casaco");

    expect(hasUnsentWork()).toBe(true);
  });

  it("depois da saída sem nada digitado, outro produto conta ao digitar e deixa de contar ao desfazer", async () => {
    const user = await openEditing();
    await jacketLeaves();
    expect(hasUnsentWork()).toBe(false);

    await user.click(screen.getByRole("button", { name: "Editar Camisa" }));
    await screen.findByRole("dialog");
    expect(hasUnsentWork()).toBe(false);
    await typeName(user, "Camiseta");
    expect(hasUnsentWork()).toBe(true);

    await typeName(user, "Camisa");
    expect(hasUnsentWork()).toBe(false);
  });

  it("Esc com o nome alterado e, depois, o produto sai da lista: continua contando", async () => {
    const user = await openEditing();
    await typeName(user, "Casaco");
    await user.keyboard("{Escape}");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    act(() => listing.setProducts([shirt]));

    await vi.waitFor(() => expect(hasUnsentWork()).toBe(true));
  });

  it("depois da saída, o produto novo conta ao digitar e deixa de contar ao cancelar", async () => {
    const user = await openEditing();
    await jacketLeaves();

    await user.click(screen.getByRole("button", { name: "Novo produto" }));
    await screen.findByRole("dialog");
    expect(hasUnsentWork()).toBe(false);
    await typeName(user, "Casaco");
    expect(hasUnsentWork()).toBe(true);

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await vi.waitFor(() => expect(hasUnsentWork()).toBe(false));
  });

  it("a variação digitada deixa de contar quando outro produto é aberto", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Variantes" })
    );
    await screen.findByRole("dialog");
    await user.click(screen.getByRole("button", { name: "Digitar variante" }));
    await jacketLeaves();
    expect(hasUnsentWork()).toBe(true);

    await user.click(screen.getByRole("button", { name: "Editar Camisa" }));
    await screen.findByRole("dialog");

    expect(hasUnsentWork()).toBe(false);
  });
});
