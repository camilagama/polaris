// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const archive = vi.fn();
const categoryList = vi.fn();
const create = vi.fn();
const getVariants = vi.fn();
const productList = vi.fn();
const update = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => categoryList() },
    product: {
      archive: (input: unknown) => archive(input),
      create: (input: unknown) => create(input),
      getVariants: () => getVariants(),
      list: () => productList(),
      update: (input: unknown) => update(input),
    },
  },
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
const PRICE_FIELD = /Preço de tabela/;
const CREATED = /Produto “Caneca” cadastrado/;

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
const jacket = product(1, "Jaqueta");
const shirt = product(2, "Camisa");

function renderPage() {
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
  return userEvent.setup();
}

async function renameTo(
  user: ReturnType<typeof userEvent.setup>,
  name: string
) {
  const field = screen.getByRole("textbox", { name: NAME_FIELD });
  await user.clear(field);
  await user.type(field, name);
  await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
}

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  categoryList.mockResolvedValue({ categories: [] });
  productList.mockResolvedValue({ products: [jacket, shirt] });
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
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("salvar de novo na tela de Produtos", { timeout: 30_000 }, () => {
  it("com o diálogo mantido e a lista ainda não relida, o segundo salvar vai com a versão que o primeiro devolveu", async () => {
    update
      .mockResolvedValueOnce({
        changed: true,
        product: { ...jacket, name: "Casaco", version: 2 },
      })
      .mockResolvedValue({
        changed: true,
        product: { ...jacket, name: "Parka", version: 3 },
      });
    const user = renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Variantes" })
    );
    await user.type(
      await screen.findByRole("textbox", { name: PRICE_FIELD }),
      "10"
    );
    await user.click(screen.getByRole("tab", { name: "Dados" }));
    productList.mockReturnValue(new Promise(() => undefined));

    await renameTo(user, "Casaco");
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    await renameTo(user, "Parka");

    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1]?.[0]).toMatchObject({ expectedVersion: 2 });
  });

  it("depois de 'já foi cadastrado com outros dados', tocar de novo cadastra um produto novo", async () => {
    let taken: string | null = null;
    create.mockImplementation((input: { name: string; productId: string }) => {
      taken ??= input.productId;
      return input.productId === taken
        ? Promise.reject(
            Object.assign(new Error("CONFLICT"), {
              code: "CONFLICT",
              data: { reason: "product_create_conflict" },
              defined: true,
            })
          )
        : Promise.resolve({ ...product(3, input.name) });
    });
    const user = renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Novo produto" })
    );
    await user.type(
      await screen.findByRole("textbox", { name: NAME_FIELD }),
      "Caneca"
    );
    await user.type(screen.getByRole("textbox", { name: PRICE_FIELD }), "10");
    const submit = () =>
      user.click(screen.getByRole("button", { name: "Cadastrar produto" }));
    await submit();
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));

    await submit();

    expect(await screen.findByText(CREATED)).toBeTruthy();
  });

  it("o salvamento não oferece Desfazer do arquivamento que terminou com o diálogo aberto", async () => {
    let finishArchive: (value: unknown) => void = () => undefined;
    archive.mockReturnValue(
      new Promise((resolve) => {
        finishArchive = resolve;
      })
    );
    update.mockResolvedValue({
      changed: true,
      product: { ...jacket, name: "Casaco", version: 2 },
    });
    const user = renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Camisa" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));
    await user.click(screen.getByRole("button", { name: "Editar Jaqueta" }));
    await screen.findByRole("dialog");
    await act(async () => {
      finishArchive({
        changed: true,
        product: { ...shirt, status: "archived", version: 2 },
      });
      await Promise.resolve();
    });

    await renameTo(user, "Casaco");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull();
  });
});
