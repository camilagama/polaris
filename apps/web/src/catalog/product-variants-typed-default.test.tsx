// @vitest-environment happy-dom
import type {
  ProductReadModel,
  ProductVariantConfigurationReadModel,
} from "@polaris/contracts";
import {
  cleanup,
  configure,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  configureVariants: vi.fn(),
  getVariants: vi.fn(),
  list: vi.fn(),
  setVariantListPrice: vi.fn(),
  setVariantSku: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: api,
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

const ORGANIZATION = {
  id: "org_1",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

const product: ProductReadModel = {
  archivedAt: null,
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Jaqueta",
  organizationId: ORGANIZATION.id,
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};

const unconfigured = (
  { listPrice = null as string | null, sku = null as string | null } = {},
  productVersion = 1
) =>
  ({
    configured: false,
    options: [],
    productId: product.id,
    productVersion,
    variants: [
      {
        id: "v0",
        isDefault: true,
        listPrice,
        position: null,
        sku,
        values: [],
        version: 1,
      },
    ],
  }) as unknown as ProductVariantConfigurationReadModel;

const configuredWith = (listPrice: string | null) =>
  ({
    configured: true,
    options: [],
    productId: product.id,
    productVersion: 3,
    variants: [
      {
        id: "v1",
        isDefault: false,
        listPrice,
        position: 0,
        sku: null,
        values: [{ optionName: "color", optionValueName: "Azul" }],
        version: 1,
      },
    ],
  }) as unknown as ProductVariantConfigurationReadModel;

const PRICE_ONLY =
  "Salve o preço digitado antes de salvar as variantes: a configuração substitui a variante padrão.";
const SKU_ONLY =
  "Apague o SKU digitado antes de salvar as variantes: a configuração substitui a variante padrão.";
const BOTH =
  "Salve o preço e apague o SKU digitado antes de salvar as variantes: a configuração substitui a variante padrão.";
const INCOMPLETE = "Escolha um valor em cada combinação.";
const SAVED_SKU = /Limpe o SKU da variante padrão antes de configurar/;
const TYPED_SENTENCE = /digitado antes de salvar as variantes/;

const NO_CHANGE_AFTER_SAVE =
  "Depois de salvar, não dá para incluir, trocar nem remover combinações. SKU e preço podem mudar.";
const PRICE_FIELD = /^Preço de tabela ·/;
const SKU_FIELD = /^SKU ·/;
const VALUES_FIELD = /Valores de Cor/;
const ADD_ALL = /Adicionar todas as combinações/;

type User = ReturnType<typeof userEvent.setup>;

const field = (name: RegExp) =>
  screen.getByRole("textbox", { name }) as HTMLInputElement;

const saveVariants = () =>
  screen.getByRole("button", { name: "Salvar variantes" });

/** The sentences the button points to, as a screen reader hears them. */
const buttonReason = () =>
  (saveVariants().getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");

function expectOff(sentence: string) {
  expect(saveVariants().getAttribute("aria-disabled")).toBe("true");
  expect((saveVariants() as HTMLButtonElement).disabled).toBe(false);
  expect(buttonReason()).toBe(`${sentence} ${NO_CHANGE_AFTER_SAVE}`);
  expect(screen.getAllByText(sentence)).toHaveLength(1);
}

function expectOn() {
  expect(saveVariants().getAttribute("aria-disabled")).toBeNull();
  expect(screen.queryByText(TYPED_SENTENCE)).toBeNull();
}

/** Opens the tab "Variantes" of the product, as the store owner does, on the page that keeps what is typed. */
async function openVariants(configuration = unconfigured()) {
  api.getVariants.mockResolvedValue(configuration);
  render(
    <StaticOrganizationProvider organization={ORGANIZATION}>
      <TabPanelScope>
        <ProductsPage />
      </TabPanelScope>
    </StaticOrganizationProvider>
  );
  const user = userEvent.setup();
  await openTab(user);
  return user;
}

async function openTab(user: User) {
  await user.click(
    await screen.findByRole("button", { name: `Editar ${product.name}` })
  );
  await user.click(await screen.findByRole("tab", { name: "Variantes" }));
  await screen.findByRole("button", { name: "Salvar variantes" });
}

async function chooseColor(user: User) {
  await user.click(screen.getByRole("checkbox", { name: "Cor" }));
  await user.type(field(VALUES_FIELD), "Azul");
}

async function buildCombination(user: User) {
  await chooseColor(user);
  await user.click(screen.getByRole("button", { name: ADD_ALL }));
  await screen.findByText("Combinação 1");
}

async function tapAndPressEnter(user: User) {
  await user.click(saveVariants());
  expect(api.configureVariants).not.toHaveBeenCalled();
  saveVariants().focus();
  await user.keyboard("{Enter}");
}

// the whole screen in a DOM is slow on a loaded machine
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  window.history.replaceState(null, "", "/products");
  api.list.mockResolvedValue({ products: [product] });
  api.configureVariants.mockResolvedValue({
    configuration: configuredWith(null),
    product: { ...product, version: 3 },
  });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("o digitado na variante padrão não some em Salvar variantes", () => {
  it.each([
    { price: "25", sentence: PRICE_ONLY, sku: "" },
    { price: "", sentence: SKU_ONLY, sku: "JQ-1" },
    { price: "25", sentence: BOTH, sku: "JQ-1" },
  ])(
    "com preço «$price» e SKU «$sku» não envia, por toque nem por Enter",
    async ({ price, sku, sentence }) => {
      const user = await openVariants();
      if (price) {
        await user.type(field(PRICE_FIELD), price);
      }
      if (sku) {
        await user.type(field(SKU_FIELD), sku);
      }
      await buildCombination(user);

      await tapAndPressEnter(user);

      expect(api.configureVariants).not.toHaveBeenCalled();
      expectOff(sentence);
      expect(field(PRICE_FIELD).value).toBe(price);
      expect(field(SKU_FIELD).value).toBe(sku);
    }
  );

  it("depois de Salvar preço, envia com a versão que tem o preço salvo", async () => {
    api.setVariantListPrice.mockResolvedValue({
      changed: true,
      configuration: unconfigured({ listPrice: "25.00" }, 2),
      product: { ...product, version: 2 },
    });
    api.configureVariants.mockResolvedValue({
      configuration: configuredWith("25.00"),
      product: { ...product, version: 3 },
    });
    const user = await openVariants();
    await user.type(field(PRICE_FIELD), "25");
    await buildCombination(user);
    expectOff(PRICE_ONLY);

    await user.click(screen.getByRole("button", { name: "Salvar preço" }));
    await screen.findByText("Preço salvo.");
    expectOn();
    await user.click(saveVariants());

    await screen.findByText("Variantes configuradas e salvas.");
    expect(api.configureVariants).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ expectedVersion: 2 })
    );
    expect(field(PRICE_FIELD).value).toBe("25,00");
  });

  it("apagar o SKU digitado libera o botão", async () => {
    const user = await openVariants();
    await user.type(field(SKU_FIELD), "JQ-1");
    await buildCombination(user);
    expectOff(SKU_ONLY);

    await user.clear(field(SKU_FIELD));

    expectOn();
    await user.click(saveVariants());
    expect(api.configureVariants).toHaveBeenCalledOnce();
  });

  it("o preço de volta ao salvo, mesmo escrito de outro jeito, libera sem salvar", async () => {
    const user = await openVariants(unconfigured({ listPrice: "10.00" }));
    await buildCombination(user);
    expectOn();

    await user.clear(field(PRICE_FIELD));
    expectOff(PRICE_ONLY);
    await user.type(field(PRICE_FIELD), "12");
    expectOff(PRICE_ONLY);
    await user.clear(field(PRICE_FIELD));
    await user.type(field(PRICE_FIELD), "10");

    expectOn();
    await user.click(saveVariants());
    expect(api.configureVariants).toHaveBeenCalledOnce();
    expect(api.setVariantListPrice).not.toHaveBeenCalled();
  });

  it("o SKU já salvo vem primeiro, e o digitado só depois de limpo", async () => {
    api.setVariantSku.mockResolvedValue({
      changed: true,
      configuration: unconfigured({}, 2),
      product: { ...product, version: 2 },
    });
    const user = await openVariants(unconfigured({ sku: "ANTIGO" }));
    await user.type(field(PRICE_FIELD), "25");
    await buildCombination(user);
    expect(buttonReason()).toMatch(SAVED_SKU);
    expect(screen.queryByText(TYPED_SENTENCE)).toBeNull();

    await user.click(
      screen.getByRole("button", {
        name: 'Limpar SKU "ANTIGO" da variante padrão',
      })
    );
    await screen.findByText(PRICE_ONLY);

    expectOff(PRICE_ONLY);
    expect(field(PRICE_FIELD).value).toBe("25");
  });

  it("o digitado vem antes de 'Nenhuma combinação adicionada' e continua valendo depois de fechar e reabrir", async () => {
    const user = await openVariants();
    await user.type(field(PRICE_FIELD), "25");
    await chooseColor(user);
    expectOff(PRICE_ONLY);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await openTab(user);

    expectOff(PRICE_ONLY);
    expect(field(PRICE_FIELD).value).toBe("25");
  });

  it("o digitado vem antes da combinação incompleta, uma frase por vez", async () => {
    const user = await openVariants();
    await user.type(field(PRICE_FIELD), "25");
    await chooseColor(user);
    await user.click(
      screen.getByRole("button", { name: "Adicionar combinação" })
    );

    expectOff(PRICE_ONLY);
    expect(screen.queryByText(INCOMPLETE)).toBeNull();

    await user.clear(field(PRICE_FIELD));

    expectOff(INCOMPLETE);
  });
});
