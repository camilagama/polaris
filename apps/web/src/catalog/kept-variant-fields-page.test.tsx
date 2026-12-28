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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const configureVariants = vi.fn();
const getVariants = vi.fn();
const setVariantSku = vi.fn();
const update = vi.fn();
let products: ProductReadModel[] = [];

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: {
      configureVariants: (input: unknown) => configureVariants(input),
      getVariants: (input: { id: string }) => getVariants(input),
      list: () => Promise.resolve({ products }),
      setVariantSku: (input: unknown) => setVariantSku(input),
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
const SKU = /^SKU/;
const ADD_ALL = /Adicionar todas as combinações/;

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

const variant = (id: string, position: number | null, value?: string) => ({
  id,
  isDefault: position === null || position === 1,
  listPrice: null,
  position,
  sku: null,
  values: value ? [{ optionName: "color", optionValueName: value }] : [],
  version: 1,
});

const simple = (of: ProductReadModel) => ({
  configured: false,
  options: [],
  productId: of.id,
  productVersion: 1,
  variants: [variant(`${of.name}-v`, null)],
});

const twoColors = {
  configured: true,
  options: [],
  productId: jacket.id,
  productVersion: 1,
  variants: [variant("azul", 1, "Azul"), variant("preto", 2, "Preto")],
};

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  window.history.replaceState(null, "", "/products");
  products = [jacket, shirt];
  getVariants.mockImplementation(({ id }: { id: string }) =>
    Promise.resolve(simple(id === jacket.id ? jacket : shirt))
  );
  update.mockResolvedValue({
    changed: true,
    product: { ...jacket, name: "Casaco", version: 2 },
  });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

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

type User = ReturnType<typeof userEvent.setup>;

async function openVariants(user: User, name: string) {
  await user.click(
    await screen.findByRole("button", { name: `Mais ações para ${name}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Variantes" }));
  await screen.findByRole("dialog", { name });
  await screen.findAllByRole("textbox", { name: SKU });
}

async function closeWithEsc(user: User) {
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

const textbox = (name: RegExp | string) =>
  screen.getByRole<HTMLInputElement>("textbox", { name });

const colorOption = () => screen.getByRole("checkbox", { name: "Cor" });

async function renameAndSave(user: User) {
  await user.click(screen.getByRole("tab", { name: "Dados" }));
  await user.clear(textbox(NAME_FIELD));
  await user.type(textbox(NAME_FIELD), "Casaco");
  await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
}

describe("o que fica guardado das variantes de um produto", {
  timeout: 30_000,
}, () => {
  it("a resposta de Salvar variantes de um produto fechado não apaga o que se marcou em outro", async () => {
    let answerSave = (): void => undefined;
    configureVariants.mockReturnValue(
      new Promise((resolve) => {
        answerSave = () => {
          const saved = { ...jacket, name: "Jaqueta nova", version: 2 };
          products = [saved, shirt];
          resolve({
            changed: true,
            configuration: { ...twoColors, productVersion: 2 },
            product: saved,
          });
        };
      })
    );
    const user = renderPage();
    await openVariants(user, "Jaqueta");
    await user.click(colorOption());
    await user.type(textbox("Valores de Cor"), "Azul{Enter}Preto");
    await user.click(screen.getByRole("button", { name: ADD_ALL }));
    await user.click(
      await screen.findByRole("button", { name: "Salvar variantes" })
    );
    await waitFor(() => expect(configureVariants).toHaveBeenCalledTimes(1));
    await closeWithEsc(user);

    await openVariants(user, "Camisa");
    await user.click(colorOption());
    await act(async () => answerSave());
    // the list is read again only once the answer is handled
    await screen.findByRole("button", {
      hidden: true,
      name: "Mais ações para Jaqueta nova",
    });
    await closeWithEsc(user);
    await openVariants(user, "Camisa");

    expect(colorOption().getAttribute("aria-checked")).toBe("true");
  });

  it("opção marcada e desmarcada não segura o diálogo ao salvar os Dados", async () => {
    const user = renderPage();
    await openVariants(user, "Jaqueta");
    await user.click(colorOption());
    await user.click(colorOption());

    await renameAndSave(user);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("SKU digitado e apagado não segura o diálogo ao salvar os Dados", async () => {
    const user = renderPage();
    await openVariants(user, "Jaqueta");
    await user.type(textbox(SKU), "J{Backspace}");

    await renameAndSave(user);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("a resposta do primeiro SKU, com o diálogo fechado, não apaga o segundo ainda não salvo", async () => {
    getVariants.mockResolvedValue(twoColors);
    let answerFirst = (): void => undefined;
    setVariantSku
      .mockReturnValueOnce(
        new Promise((resolve) => {
          answerFirst = () =>
            resolve({
              changed: true,
              configuration: {
                ...twoColors,
                productVersion: 2,
                variants: [
                  { ...twoColors.variants[0], sku: "AZ-1" },
                  twoColors.variants[1],
                ],
              },
              product: { ...jacket, version: 2 },
            });
        })
      )
      // the second stays on its way: the product is reopened before its answer
      .mockReturnValue(new Promise(() => undefined));
    const user = renderPage();
    await openVariants(user, "Jaqueta");
    await user.type(textbox("SKU · Cor: Azul"), "AZ-1");
    await user.type(textbox("SKU · Cor: Preto"), "PR-1");
    await user.click(screen.getByRole("button", { name: "Salvar SKUs" }));
    const footer = document.querySelector<HTMLElement>(
      '[data-slot="dialog-footer"]'
    ) as HTMLElement;
    await user.click(within(footer).getByRole("button", { name: "Fechar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await act(async () => answerFirst());
    await waitFor(() => expect(setVariantSku).toHaveBeenCalledTimes(2));

    await openVariants(user, "Jaqueta");

    expect(textbox("SKU · Cor: Preto").value).toBe("PR-1");
  });
});
