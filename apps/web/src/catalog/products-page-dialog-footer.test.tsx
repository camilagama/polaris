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

const getVariants = vi.fn();
const productList = vi.fn();
const setVariantListPrice = vi.fn();
const setVariantSku = vi.fn();
const update = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.reject(new Error("no plan")) },
    category: { list: () => Promise.resolve({ categories: [] }) },
    product: {
      getVariants: () => getVariants(),
      list: (input: unknown) => productList(input),
      setVariantListPrice: (input: unknown) => setVariantListPrice(input),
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
import { hasUnsentWork } from "../lib/unsent-work";
import { ProductsPage } from "./products-page";

const organizationId = "org_1";
const NAME_FIELD = /Nome do produto/;
const PRICE = /^Preço de tabela ·/;
const SKU = /^SKU/;
const MISSING_TAB = /Falta tocar/;
const RENAMED_NOTICE = /Produto “Casaco” atualizado/;

const jacket: ProductReadModel = {
  variants: [{ listPrice: null, sku: null, values: [] }],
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

const configuration = {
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
};

// the whole screen in a DOM is slow on a loaded machine
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  productList.mockResolvedValue({ products: [jacket] });
  getVariants.mockResolvedValue(configuration);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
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

async function openTab(user: User, tab: "Imagens" | "Variantes") {
  await user.click(
    await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
  );
  await user.click(await screen.findByRole("menuitem", { name: tab }));
  await screen.findByRole("dialog");
}

function footer(): HTMLElement {
  const found = document.querySelector<HTMLElement>(
    '[data-slot="dialog-footer"]'
  );
  if (!found) {
    throw new Error("no footer");
  }
  return found;
}

const footerButtons = () =>
  within(footer())
    .getAllByRole("button")
    .map((button) => button.textContent);

async function closeByFooter(user: User) {
  await user.click(within(footer()).getByRole("button", { name: "Fechar" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

async function typeName(user: User, text: string) {
  await user.click(screen.getByRole("tab", { name: "Dados" }));
  const name = screen.getByRole("textbox", { name: NAME_FIELD });
  await user.clear(name);
  await user.type(name, text);
}

const typedIn = (field: HTMLElement) => (field as HTMLInputElement).value;

describe("rodapé do produto fora da aba Dados", { timeout: 30_000 }, () => {
  it("sem mudança nos Dados, Variantes e Imagens ficam só com Fechar; a aba Dados não muda", async () => {
    const user = renderPage();
    await openTab(user, "Variantes");
    expect(footerButtons()).toEqual(["Fechar"]);

    await user.click(screen.getByRole("tab", { name: "Imagens" }));
    expect(footerButtons()).toEqual(["Fechar"]);

    await user.click(screen.getByRole("tab", { name: "Dados" }));
    expect(footerButtons()).toEqual(["Cancelar", "Salvar alterações"]);
  });

  it("um espaço na ponta do nome não é mudança nos Dados", async () => {
    const user = renderPage();
    await openTab(user, "Variantes");
    await typeName(user, "Jaqueta ");

    await user.click(screen.getByRole("tab", { name: "Variantes" }));

    expect(footerButtons()).toEqual(["Fechar"]);
  });

  it("com o nome mudado, Variantes mostra Cancelar e Salvar alterações, e salvar envia os Dados", async () => {
    update.mockResolvedValue({
      changed: true,
      product: { ...jacket, name: "Casaco", version: 2 },
    });
    const user = renderPage();
    await openTab(user, "Variantes");
    await typeName(user, "Casaco");
    await user.click(screen.getByRole("tab", { name: "Variantes" }));
    expect(footerButtons()).toEqual(["Cancelar", "Salvar alterações"]);

    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(update).toHaveBeenCalledWith({
      categoryId: null,
      description: null,
      expectedVersion: 1,
      id: jacket.id,
      name: "Casaco",
      organizationId,
    });
  });

  it("salvar os Dados e continuar no diálogo: sobra o Fechar e o foco fica no aviso do topo", async () => {
    update.mockResolvedValue({
      changed: true,
      product: { ...jacket, name: "Casaco", version: 2 },
    });
    const user = renderPage();
    await openTab(user, "Variantes");
    await user.type(
      await screen.findByRole("textbox", { name: PRICE }),
      "49,90"
    );
    await typeName(user, "Casaco");
    await user.click(screen.getByRole("tab", { name: "Variantes" }));

    // the list read again is still the old one: the save's own answer is what is saved now
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    const notice = await screen.findByText(MISSING_TAB);
    await waitFor(() => expect(footerButtons()).toEqual(["Fechar"]));
    await waitFor(() =>
      expect(document.activeElement?.contains(notice)).toBe(true)
    );
    expect(document.activeElement).not.toBe(document.body);
  });

  it("o Fechar que some com o foco nele, sem salvamento dos Dados, deixa o foco na aba aberta", async () => {
    setVariantListPrice.mockResolvedValue({
      changed: true,
      configuration,
      product: jacket,
    });
    const user = renderPage();
    await openTab(user, "Variantes");
    await user.type(
      await screen.findByRole("textbox", { name: PRICE }),
      "49,90"
    );
    // the price saved asks for the list again, and another device has renamed the product meanwhile
    let answerList = (): void => undefined;
    productList.mockReturnValue(
      new Promise((resolve) => {
        answerList = () =>
          resolve({ products: [{ ...jacket, name: "Casaco", version: 2 }] });
      })
    );
    await user.click(screen.getByRole("button", { name: "Salvar preço" }));
    await screen.findByText("Preço salvo.");
    within(footer()).getByRole("button", { name: "Fechar" }).focus();

    await act(async () => answerList());

    await waitFor(() =>
      expect(footerButtons()).toEqual(["Cancelar", "Salvar alterações"])
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("tab", { name: "Variantes" })
      )
    );
  });

  it("Fechar com o preço e o SKU digitados e não enviados: reabrir o produto traz os dois", async () => {
    const user = renderPage();
    await openTab(user, "Variantes");
    await user.type(
      await screen.findByRole("textbox", { name: PRICE }),
      "49,90"
    );
    await user.type(screen.getByRole("textbox", { name: SKU }), "JQ-1");

    await closeByFooter(user);
    expect(hasUnsentWork()).toBe(true);
    await openTab(user, "Variantes");

    expect(typedIn(await screen.findByRole("textbox", { name: PRICE }))).toBe(
      "49,90"
    );
    expect(typedIn(screen.getByRole("textbox", { name: SKU }))).toBe("JQ-1");
    expect(setVariantListPrice).not.toHaveBeenCalled();
    expect(setVariantSku).not.toHaveBeenCalled();
  });

  it("Cancelar descarta o preço digitado, como o resto do rascunho", async () => {
    const user = renderPage();
    await openTab(user, "Variantes");
    await user.type(
      await screen.findByRole("textbox", { name: PRICE }),
      "49,90"
    );

    await user.click(screen.getByRole("tab", { name: "Dados" }));
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(hasUnsentWork()).toBe(false);
    await openTab(user, "Variantes");

    expect(typedIn(await screen.findByRole("textbox", { name: PRICE }))).toBe(
      ""
    );
  });

  it("preço salvo com a resposta chegando depois de fechar não fica como trabalho não enviado", async () => {
    let answerSave = (): void => undefined;
    setVariantListPrice.mockReturnValue(
      new Promise((resolve) => {
        answerSave = () =>
          resolve({ changed: true, configuration, product: jacket });
      })
    );
    const user = renderPage();
    await openTab(user, "Variantes");
    await user.type(
      await screen.findByRole("textbox", { name: PRICE }),
      "49,90"
    );
    await user.click(screen.getByRole("button", { name: "Salvar preço" }));
    await closeByFooter(user);
    expect(hasUnsentWork()).toBe(true);

    await act(async () => answerSave());

    await waitFor(() => expect(hasUnsentWork()).toBe(false));
  });

  it("Alterar preço rola o corpo até o Salvar preço", async () => {
    const scrolled: string[] = [];
    const scroll = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(function scrollSpy(this: Element) {
        scrolled.push(this.textContent ?? "");
      });
    const user = renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Jaqueta" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Alterar preço" })
    );

    await waitFor(() => expect(scrolled).toContain("Salvar preço"));
    expect(document.activeElement).toBe(
      screen.getByRole("textbox", { name: PRICE })
    );
    scroll.mockRestore();
  });

  it("salvar os Dados sem ter aberto Variantes de novo avisa do preço guardado e não fecha", async () => {
    update.mockResolvedValue({
      changed: true,
      product: { ...jacket, name: "Casaco", version: 2 },
    });
    const user = renderPage();
    await openTab(user, "Variantes");
    await user.type(
      await screen.findByRole("textbox", { name: PRICE }),
      "49,90"
    );
    await closeByFooter(user);

    // the row opens on "Dados"
    await user.click(screen.getByRole("button", { name: "Editar Jaqueta" }));
    await screen.findByRole("dialog");
    await typeName(user, "Casaco");
    await waitFor(() => expect(getVariants).toHaveBeenCalledTimes(2));
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(await screen.findByText(MISSING_TAB)).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("com as variantes ainda por ler, salvar os Dados não fecha por cima do preço guardado", async () => {
    update.mockResolvedValue({
      changed: true,
      product: { ...jacket, name: "Casaco", version: 2 },
    });
    const user = renderPage();
    await openTab(user, "Variantes");
    await user.type(
      await screen.findByRole("textbox", { name: PRICE }),
      "49,90"
    );
    await closeByFooter(user);

    getVariants.mockReturnValue(new Promise(() => undefined));
    await user.click(screen.getByRole("button", { name: "Editar Jaqueta" }));
    await screen.findByRole("dialog");
    await typeName(user, "Casaco");
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(await screen.findByText(RENAMED_NOTICE)).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
