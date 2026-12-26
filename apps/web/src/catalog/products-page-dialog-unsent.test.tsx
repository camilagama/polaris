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

const getVariants = vi.fn();
const productList = vi.fn();
const update = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: {
      getVariants: () => getVariants(),
      list: (input: unknown) => productList(input),
      update: (input: unknown) => update(input),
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
import { ProductsPage } from "./products-page";

const organizationId = "org_1";
const NAME_FIELD = /Nome do produto/;
const PRICE = /^Preço de tabela ·/;
const SKU = /^SKU/;
const RENAMED = "Produto “Casaco” atualizado.";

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
  variants: [{ listPrice: null, sku: null, values: [] }],
  version: 1,
};

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  window.history.replaceState(null, "", "/products");
  productList.mockResolvedValue({ products: [jacket] });
  getVariants.mockResolvedValue({
    configured: false,
    options: [],
    productId: jacket.id,
    productVersion: 1,
    variants: [
      {
        id: "v0",
        isDefault: true,
        listPrice: null,
        position: null,
        sku: null,
        values: [],
        version: 1,
      },
    ],
  });
  update.mockResolvedValue({
    changed: true,
    product: { ...jacket, name: "Casaco", version: 2 },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderPage() {
  const view = render(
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
  return { ...view, user: userEvent.setup() };
}

type User = ReturnType<typeof userEvent.setup>;

async function openByRow(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Editar Jaqueta" })
  );
  await screen.findByRole("dialog");
}

async function openVariants(user: User) {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Variantes" }));
  await screen.findByRole("dialog");
}

async function closeWithEsc(user: User) {
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

const nameField = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: NAME_FIELD });

async function rename(user: User) {
  await user.click(screen.getByRole("tab", { name: "Dados" }));
  await user.clear(nameField());
  await user.type(nameField(), "Casaco");
  await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
}

describe("salvar os Dados com algo por enviar em Variantes", {
  timeout: 30_000,
}, () => {
  it("opções marcadas e guardadas pelo Esc: reaberto em Dados, o aviso diz qual botão falta", async () => {
    const { user } = renderPage();
    await openVariants(user);
    await user.click(await screen.findByRole("checkbox", { name: "Cor" }));
    await closeWithEsc(user);

    await openByRow(user);
    await waitFor(() => expect(getVariants).toHaveBeenCalledTimes(2));
    await rename(user);

    expect(
      await screen.findByText(
        `${RENAMED} Falta tocar em Salvar variantes na aba Variantes.`
      )
    ).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("preço e depois SKU digitados: o aviso diz os dois botões", async () => {
    const { user } = renderPage();
    await openVariants(user);
    await user.type(
      await screen.findByRole("textbox", { name: PRICE }),
      "49,90"
    );
    await user.type(screen.getByRole("textbox", { name: SKU }), "JQ-1");

    await rename(user);

    expect(
      await screen.findByText(
        `${RENAMED} Falta tocar em Salvar preço e Salvar SKU na aba Variantes.`
      )
    ).toBeTruthy();
  });

  it("depois de 'Cancelar' o preço, o próximo salvamento fecha o diálogo sem pedir nada", async () => {
    const { user } = renderPage();
    await openVariants(user);
    await user.type(
      await screen.findByRole("textbox", { name: PRICE }),
      "49,90"
    );
    await user.click(screen.getByRole("tab", { name: "Dados" }));
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await openByRow(user);
    await rename(user);

    expect(await screen.findByText(RENAMED)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("Ver estoque com o nome mudado e não salvo", {
  timeout: 30_000,
}, () => {
  it("quem volta a Produtos e reabre o produto encontra o que digitou", async () => {
    const first = renderPage();
    await openByRow(first.user);
    await first.user.clear(nameField());
    await first.user.type(nameField(), "Casaco");

    await first.user.click(screen.getByRole("link", { name: "Ver estoque" }));
    expect(window.location.pathname).toBe("/inventory");
    // the app draws the Estoque in the place of Produtos
    first.unmount();

    const back = renderPage();
    await openByRow(back.user);

    expect(nameField().value).toBe("Casaco");
    expect(update).not.toHaveBeenCalled();
  });
});
